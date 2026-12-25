import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { releaseNoteProblems, tagPattern } from "../../scripts/site-release-notes.mjs";

const tag = "v0.2.0-beta.1", old = "v0.1.0-beta.2";
const page = ({ koLink = tag, ko = tag, koBody = tag, enLink = tag, en = tag, enBody = tag } = {}) => [
  `<a href="#released">${koLink}에서 다른 점</a>`, ko && `<h2 id="released">${ko}에서 다른 점</h2><p><code>${koBody}</code></p>`,
  `<h2>다음</h2><p>${old}에서는</p></section>`,
  `<a href="#released-en">what differs in ${enLink}</a>`, en && `<h2 id="released-en">What differs in ${en}</h2><p><code>${enBody}</code></p>`,
  `<h2>Next</h2><p>${old}</p>`].filter(Boolean).join("\n");

test("the current page and version pass, and mentions of old versions elsewhere are left alone", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.deepEqual(releaseNoteProblems(readFileSync(new URL("../../site/privacy.html", import.meta.url), "utf8"), `v${manifest.version}`), []);
  assert.deepEqual(releaseNoteProblems(page(), tag), []);
  assert.deepEqual(releaseNoteProblems(`<h2>다음</h2><p>${old}</p>`, tag), []);
});

test("an outdated heading, body or link is reported for its own language", () => {
  for (const [change, language, place] of [[{ ko: old }, "한국어", "제목"], [{ koBody: old }, "한국어", "절"], [{ koLink: old }, "한국어", "도입부 링크"],
    [{ en: old }, "영어", "제목"], [{ enBody: old }, "영어", "절"], [{ enLink: old }, "영어", "도입부 링크"]]) {
    const problems = releaseNoteProblems(page(change), tag);
    assert.equal(problems.length, 1, JSON.stringify(change));
    assert.match(problems[0], new RegExp(`${language} 「다른 점」 ${place}`));
  }
});

test("a section left in only one language is reported", () => {
  assert.ok(releaseNoteProblems(page({ en: "" }), tag).some(problem => problem.includes("한국어에만")));
  assert.ok(releaseNoteProblems(page({ ko: "" }), tag).some(problem => problem.includes("영어에만")));
});

test("a full stop or .zip after the tag is not part of it, and a longer tag is a different one", () => {
  for (const koBody of [`${tag}.`, `${tag}.zip`, `${tag}.zip.`]) assert.deepEqual(releaseNoteProblems(page({ koBody }), tag), [], koBody);
  for (const enBody of [`${tag}-rc`, `${tag}.2`, "v0.2.0"]) assert.equal(releaseNoteProblems(page({ enBody }), tag).length, 1, enBody);
  assert.equal(`${old}.zip, ${old}-rc.`.replace(tagPattern, tag), `${tag}.zip, ${tag}.`);
});
