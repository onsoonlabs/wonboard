import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {checkSpellingDataPolicy} from '../../scripts/check-spelling-data-policy.mjs';

const bytes=Buffer.from('synthetic test data');
const digest=createHash('sha256').update(bytes).digest('hex');
const record={file:'asset',sha256:digest,licenses:['MIT'],notices:[{file:'notice',sha256:digest}]};

test('all documented application builds run the data policy before compilation',async()=>{
  const {scripts}=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8'));
  for(const name of ['build','build:sites','build:desktop','build:extension']) {
    assert.ok(scripts[name].startsWith('node scripts/check-spelling-data-policy.mjs && '),name);
  }
});

test('reviewed bytes under the explicit allowlist pass, custom terms do not',async()=>{
  assert.equal((await checkSpellingDataPolicy(async()=>bytes,[record])).passed,true);
  const result=await checkSpellingDataPolicy(async()=>bytes,[{...record,licenses:['Apache-2.0','LicenseRef-ESDB']}]);
  assert.equal(result.passed,false);
  assert.deepEqual(result.problems[0],{file:'asset',reason:'outside-license-allowlist',licenses:['LicenseRef-ESDB']});
});

test('changed payloads, changed notices and missing files require a new review',async()=>{
  for(const file of ['asset','notice']) {
    const changed=await checkSpellingDataPolicy(async name=>name===file?Buffer.from('changed'):bytes,[record]);
    assert.deepEqual(changed.problems,[{file,reason:'changed-since-review'}]);
    const missing=await checkSpellingDataPolicy(async name=>{if(name===file)throw Error('missing');return bytes;},[record]);
    assert.deepEqual(missing.problems,[{file,reason:'missing-or-unreadable'}]);
  }
  assert.equal((await checkSpellingDataPolicy(async()=>bytes,[])).passed,false);
});

// ---------------------------------------------------------------------------
// Single source for the reviewed hashes.
//
// stage-proofreading-bundle.mjs used to pin its own copies of the payload and
// notice digests. When morphology.json was regenerated the policy record moved
// and the staging copy did not, so the Worker qualification command threw on
// main while the build gate passed. Nothing called it and there is no CI, so
// the drift was invisible. These tests keep the hashes in one place and require
// a failed review to stop before any network acquisition or artifact write.
// ---------------------------------------------------------------------------
import {mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readReviewedAssets,reviewedAssets} from '../../scripts/check-spelling-data-policy.mjs';
import {stageProofreadingBundle} from '../../scripts/stage-proofreading-bundle.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const LEXICON='third_party/spelling/generated/lexicon.json';
const MORPHOLOGY='third_party/spelling/generated/morphology.json';
const OKT='third_party/spelling/open-korean-text/LICENSE';
const MECAB='third_party/spelling/mecab-ko-dic/COPYING';
const tree={
  [LEXICON]:Buffer.from(JSON.stringify({ko:{noun:['책']},en:['a']})+'\n'),
  [MORPHOLOGY]:Buffer.from(JSON.stringify({forms:[]})+'\n'),
  [OKT]:Buffer.from('Apache-2.0 fixture notice\n'),
  [MECAB]:Buffer.from('Apache-2.0 fixture copying\n'),
  LICENSE:Buffer.from('MIT fixture license\n'),
};
const records=[
  {file:LEXICON,sha256:sha(tree[LEXICON]),licenses:['Apache-2.0','MIT'],
    notices:[{file:OKT,sha256:sha(tree[OKT])},{file:'LICENSE',sha256:sha(tree.LICENSE)}]},
  {file:MORPHOLOGY,sha256:sha(tree[MORPHOLOGY]),licenses:['Apache-2.0'],
    notices:[{file:MECAB,sha256:sha(tree[MECAB])}]},
];
// In-memory reviewed inputs; only the candidate directory touches the filesystem.
function harness({tamper={},omit=[],counts}={}) {
  const directory=mkdtempSync(join(tmpdir(),'wonboard-wordnik-fake-'));
  writeFileSync(join(directory,'english-with-basics.json'),JSON.stringify({en:['a','b']})+'\n');
  let calls=0;
  const read=async file=>{
    if(counts)counts[file]=(counts[file]??0)+1;
    if(omit.includes(file))throw Object.assign(Error(`missing ${file}`),{code:'ENOENT'});
    if(file in tamper)return tamper[file];
    if(!(file in tree))throw Error(`unexpected read ${file}`);
    return tree[file];
  };
  const stageCandidate=async()=>{calls++;return {directory,revision:'fake-revision'};};
  return {directory,read,stageCandidate,calls:()=>calls};
}
const written=directory=>Object.fromEntries(readdirSync(directory)
  .filter(name=>name!=='english-with-basics.json').map(name=>[name,readFileSync(join(directory,name))]));

test('readReviewedAssets returns the verified bytes and reads each file once',async()=>{
  const counts={};
  const {report,assets}=await readReviewedAssets(harness({counts}).read,records);
  assert.equal(report.passed,true);
  // Same buffer identity: the consumer stages exactly what the check hashed.
  assert.equal(assets.get(LEXICON),tree[LEXICON]);
  assert.equal(assets.get(MORPHOLOGY),tree[MORPHOLOGY]);
  assert.equal(assets.get(MECAB),tree[MECAB]);
  assert.equal(assets.get('LICENSE'),tree.LICENSE);
  assert.deepEqual(assets.size,Object.keys(tree).length);
  for(const file of Object.keys(tree))assert.equal(counts[file],1,`read exactly once: ${file}`);
});

test('staging succeeds from the shared records and writes the verified bytes',async()=>{
  const h=harness();
  const result=await stageProofreadingBundle({read:h.read,records,stageCandidate:h.stageCandidate});
  assert.equal(h.calls(),1);
  assert.equal(result.status,'isolated qualification bundle; not release approval');
  const out=written(h.directory);
  assert.deepEqual(Object.keys(out).sort(),['MECAB-COPYING','OPEN-KOREAN-TEXT-LICENSE','bundle-manifest.json','lexicon.json','morphology.json']);
  assert.deepEqual(out['morphology.json'],tree[MORPHOLOGY],'staged bytes are the verified bytes');
  assert.deepEqual(out['OPEN-KOREAN-TEXT-LICENSE'],tree[OKT]);
  assert.deepEqual(out['MECAB-COPYING'],tree[MECAB]);
  const manifest=JSON.parse(out['bundle-manifest.json']);
  assert.equal(manifest.sourceLexiconSha256,sha(tree[LEXICON]),'equals the reviewed hash');
  assert.deepEqual(manifest.licenses,['MIT','Apache-2.0']);
  assert.equal(manifest.combinedGzipBytes,gzipSync(out['lexicon.json']).length+gzipSync(out['morphology.json']).length);
  const combined=JSON.parse(out['lexicon.json']);
  assert.deepEqual(combined.en,['a','b'],'the staged English list comes from the candidate');
  assert.deepEqual(combined.ko,{noun:['책']},'the reviewed Korean lists pass through unchanged');
});

test('a failed review stops before network acquisition and before any artifact write',async()=>{
  const cases=[
    ['changed payload',{tamper:{[MORPHOLOGY]:Buffer.from('{"forms":[1]}\n')}},/changed-since-review/],
    ['changed payload hash mismatch',{tamper:{[LEXICON]:Buffer.from('{"ko":{},"en":[]}\n')}},/changed-since-review/],
    ['missing notice',{omit:[MECAB]},/missing-or-unreadable/],
    ['missing payload',{omit:[MORPHOLOGY]},/missing-or-unreadable/],
    ['outside license allowlist',{licenses:['Apache-2.0','LicenseRef-ESDB']},/outside-license-allowlist/],
    ['empty audit',{records:[]},/empty-audit/],
  ];
  for(const [name,options,pattern] of cases){
    const h=harness(options);
    const useRecords=options.records??(options.licenses?[{...records[0],licenses:options.licenses},records[1]]:records);
    await assert.rejects(stageProofreadingBundle({read:h.read,records:useRecords,stageCandidate:h.stageCandidate}),pattern,name);
    assert.equal(h.calls(),0,`${name}: the English candidate must not be acquired`);
    assert.deepEqual(readdirSync(h.directory),['english-with-basics.json'],`${name}: no artifact was written`);
  }
});

test('a reviewed bundle above the former size cap is staged and measured',async()=>{
  const big=Buffer.from(JSON.stringify({forms:[randomBytes(2_500_000).toString('base64')]})+'\n');
  const h=harness({tamper:{[MORPHOLOGY]:big}});
  const bigRecords=[records[0],{...records[1],sha256:sha(big)}];
  const result=await stageProofreadingBundle({read:h.read,records:bigRecords,stageCandidate:h.stageCandidate});
  const out=written(h.directory);
  assert.equal(h.calls(),1);
  assert.deepEqual(out['morphology.json'],big);
  assert.ok(result.combinedGzipBytes>2_000_000);
  assert.equal(result.combinedGzipBytes,gzipSync(out['lexicon.json']).length+gzipSync(big).length);
});

test('the repository payloads stage with no second copy of the reviewed hashes',async()=>{
  const source=await readFile(new URL('../../scripts/stage-proofreading-bundle.mjs',import.meta.url),'utf8');
  assert.deepEqual(source.match(/\b[0-9a-f]{64}\b/g)??[],[],'no hardcoded sha256 constant may come back');
  // Default read and default records: the real reviewed assets. This is the case that threw on
  // main while the build gate passed, because only this file held a stale digest.
  const directory=mkdtempSync(join(tmpdir(),'wonboard-wordnik-real-'));
  writeFileSync(join(directory,'english-with-basics.json'),JSON.stringify({en:['a']})+'\n');
  await stageProofreadingBundle({stageCandidate:async()=>({directory,revision:'fake-revision'})});
  const manifest=JSON.parse(readFileSync(join(directory,'bundle-manifest.json'),'utf8'));
  const lexicon=reviewedAssets.find(record=>record.file.endsWith('generated/lexicon.json'));
  const morphology=reviewedAssets.find(record=>record.file.endsWith('generated/morphology.json'));
  assert.equal(manifest.sourceLexiconSha256,lexicon.sha256);
  const out=written(directory);
  assert.equal(sha(out['morphology.json']),morphology.sha256);
  for(const notice of morphology.notices)assert.equal(sha(out['MECAB-COPYING']),notice.sha256);
  assert.equal(manifest.combinedGzipBytes,gzipSync(out['lexicon.json']).length+gzipSync(out['morphology.json']).length);
});

// ---------------------------------------------------------------------------
// The own-license notice is a reviewed asset too.
//
// stage-wordnik-candidate.mjs used to read ../LICENSE itself, after the bundle had
// already verified and cached the reviewed bytes. Every other reviewed notice
// (Korean payload, OKT, MeCab) travelled as the verified buffer, so this one
// sub-consumer was the only place where "bytes verified" and "bytes shipped" could
// come apart: a root LICENSE changed between verification and that second read
// would reach WONBOARD-LICENSE while the policy report still said the review passed.
// ---------------------------------------------------------------------------
import {resolveOwnLicense} from '../../scripts/stage-wordnik-candidate.mjs';

test('staging hands the candidate generator the verified own-license buffer',async()=>{
  const tampered=Buffer.from('MIT fixture license CHANGED AFTER REVIEW\n');
  let served=false;
  const h=harness();
  // readReviewedAssets caches, so the policy reads LICENSE exactly once. Every later read
  // returns different bytes, which is what a file changed after verification looks like.
  const read=async file=>{
    if(file==='LICENSE'){if(served)return tampered;served=true;}
    return h.read(file);
  };
  let args=null;
  const result=await stageProofreadingBundle({read,records,
    stageCandidate:async(...a)=>{args=a;return h.stageCandidate();}});
  assert.ok(args,'the candidate generator must be called');
  // The default `stageCandidate` is `stageWordnikCandidate(fetchSource=fetch, options={})`.
  // Handing it the license object alone puts that object in `fetchSource` and the real command
  // dies with `TypeError: fetchSource is not a function`. A fake that ignored its arguments hid
  // exactly that, so the call shape is pinned here rather than only the license value.
  assert.equal(args.length,2,'exactly the fetch source and the options object');
  assert.equal(typeof args[0],'function','the first positional argument must stay the fetch source');
  assert.equal(args[0],fetch,'the default global fetch is preserved for the real generator');
  assert.equal(args[1].ownLicense,tree.LICENSE,'the generator gets the very buffer the policy hashed');
  assert.notDeepEqual(args[1].ownLicense,tampered,'a post-verification change cannot be substituted');
  assert.equal(result.status,'isolated qualification bundle; not release approval');
});

test('the default candidate generator receives a callable fetch source',async()=>{
 // Covers the path the fake `stageCandidate` in every other test replaces: the real
 // `node scripts/stage-proofreading-bundle.mjs` command. Global fetch is swapped for a sentinel
 // that throws, so a reachable generator proves it was handed something callable. Under the
 // argument-order defect the failure is `fetchSource is not a function` and the sentinel is
 // never reached, which fails both assertions.
 const h=harness();
 const realFetch=globalThis.fetch;
 let reached=false;
 globalThis.fetch=async()=>{reached=true;throw Error('SENTINEL fetch source reached');};
 try{
  await assert.rejects(stageProofreadingBundle({read:h.read,records}),/SENTINEL fetch source reached/);
 }finally{globalThis.fetch=realFetch;}
 assert.equal(reached,true,'the real generator must call the fetch source it was handed');
 assert.deepEqual(readdirSync(h.directory),['english-with-basics.json'],'no artifact is written');
});

test('an own-license notice reviewed twice or not at all is refused before acquisition',async()=>{
  for(const [name,useRecords] of [
    ['duplicated',[{...records[0],notices:[...records[0].notices,{file:'LICENSE',sha256:sha(tree.LICENSE)}]},records[1]]],
    ['absent',[{...records[0],notices:records[0].notices.filter(notice=>notice.file!=='LICENSE')},records[1]]],
  ]){
    const h=harness();
    await assert.rejects(stageProofreadingBundle({read:h.read,records:useRecords,stageCandidate:h.stageCandidate}),
      name==='duplicated'?/Expected exactly one reviewed notice LICENSE, found 2/
        :/Expected exactly one reviewed notice LICENSE, found 0/,name);
    assert.equal(h.calls(),0,`${name}: the English candidate must not be acquired`);
  }
});

test('the candidate generator prefers verified own-license bytes over its own read',async()=>{
  let reads=0;
  const verified=Buffer.from('verified own-license notice\n');
  const local=Buffer.from('read from disk after verification\n');
  const localRead=async()=>{reads++;return local;};
  assert.equal(await resolveOwnLicense({ownLicense:verified,read:localRead}),verified);
  assert.equal(reads,0,'injected bytes must not be replaced by a local read');
  assert.deepEqual(await resolveOwnLicense({read:localRead}),local);
  assert.equal(reads,1,'a standalone run still reads the repository file');
  // The default with no arguments is the standalone CLI contract.
  assert.deepEqual(await resolveOwnLicense(),await readFile(new URL('../../LICENSE',import.meta.url)));
});
