/** 태그 모양(v1.2.3, v0.1.0-beta.1-rc). 문장 끝 마침표와 뒤따르는 `.zip`은 태그가 아니다. */
export const tagPattern = /\bv\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.(?!zip\b)[0-9A-Za-z-]+)*)?/g;

/**
 * 개인정보 안내의 「그 버전에서 다른 점」 절은 그 태그에만 맞는 말이다. 한국어와 영어 절의 제목, 절 안의 태그,
 * 도입부 링크를 따로 본다. 두 절을 함께 지우는 것은 된다. 지난 버전을 말하는 다른 문단은 보지 않는다.
 */
export function releaseNoteProblems(html, tag) {
  const problems = [];
  const sections = [["한국어", "released"], ["영어", "released-en"]].map(([language, id]) => {
    const heading = html.match(new RegExp(`<h2 id="${id}">(.*?)</h2>`, "s"));
    // 제목 다음부터 그다음 제목이나 구획이 끝나는 곳까지.
    const body = heading ? html.slice(heading.index + heading[0].length).split(/<h2|<\/section>/)[0] : "";
    const links = Array.from(html.matchAll(new RegExp(`<a href="#${id}">(.*?)</a>`, "gs")), match => match[1]);
    if (!heading && links.length) problems.push(`site/privacy.html의 ${language} 도입부가 없는 절(#${id})을 가리킵니다. 링크도 지우세요.`);
    for (const [place, text] of heading ? [["제목", heading[1]], ["절", body], ...links.map(link => ["도입부 링크", link])] : []) {
      const found = text.match(tagPattern) ?? [];
      if (place !== "절" && !found.length || found.some(version => version !== tag))
        problems.push(`site/privacy.html의 ${language} 「다른 점」 ${place}이 ${tag}와 맞지 않습니다(${found.join(", ") || "버전 없음"}). 새 버전에 맞게 고치거나 두 언어의 절을 함께 지우세요.`);
    }
    return !!heading;
  });
  if (sections[0] !== sections[1]) problems.push(`site/privacy.html의 「다른 점」 절이 ${sections[0] ? "한국어" : "영어"}에만 있습니다. 두 언어를 함께 고치세요.`);
  return problems;
}
