// verify-extension-upgrade-macos.mjs의 판정. Chrome 없이 시험할 수 있게 따로 둔다.

/** 두 빌드의 저장 형식 버전이 같으면 이전을 거치지 않는다. 그런 비교를 통과로 세지 않는다. */
export function requireMigration(base, candidate, allowSame = false) {
  if (candidate < base) throw new Error(`대상 빌드의 저장 형식(v${candidate})이 이전 빌드(v${base})보다 오래됐습니다.`);
  if (candidate === base && !allowSame)
    throw new Error(`두 빌드의 저장 형식이 모두 v${base}라 형식 이전을 시험하지 못합니다. --candidate로 형식을 올린 커밋을 주거나, 새로고침만 보려면 --same-format을 붙이세요.`);
}

/** 본문을 위에서부터 적은 목록(글은 문장, 사진은 해시)이 그대로이고 끝에 새 문장만 붙었는지 본다. */
export function onlyAppended(before, after, added) {
  const expected = [[...before, added], [...before.slice(0, -1), `${before.at(-1)}${added}`]];
  return expected.some(items => JSON.stringify(items) === JSON.stringify(after));
}
