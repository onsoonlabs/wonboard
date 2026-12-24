import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {check} from '../../scripts/spelling-prototype.mjs';

// 규칙마다 한 문장씩, 교정 후보의 모든 속성과 순서를 그대로 적어 둔 표다.
// 규칙을 일부러 바꿨다면 달라진 줄만 확인하고 고친다.
const cases=JSON.parse(await readFile(new URL('../fixtures/spelling/candidates.json',import.meta.url),'utf8'));
test('every rule keeps its candidates, their properties and their order',()=>{
  for(const [text,expected] of cases)assert.deepEqual(JSON.parse(JSON.stringify(check(text))),expected,text);
});
