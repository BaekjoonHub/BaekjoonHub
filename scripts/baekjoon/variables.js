/* 백준 번들이 함께 쓰는 상수와 상태 */

// prettier-ignore
// 백준의 언어 이름 → 확장자 (출처: https://help.acmicpc.net/language/info/all 의 언어 이름과 Main.<확장자>). 버전·컴파일러가 붙은 표기는 getLanguageExtension 이 앞부분으로 찾는다.
const languageExtensions = {
    "아희": "aheui",
    "엄준식": "umm",
    "Ada": "ada",
    "Algol 68": "a68",
    "APECODE": "ape",
    "Assembly": "asm",
    "awk": "awk",
    "Bash": "sh",
    "bc": "bc",
    "Befunge": "bf",
    "Boo": "boo",
    "Brainf**k": "bf",
    "C++": "cc",
    "C#": "cs",
    "C": "c",
    "Cobol": "cob",
    "Cobra": "cobra",
    "Coq": "v",
    "Crystal": "cr",
    "Cython": "pyx",
    "Deno": "ts",
    "D": "d",
    "F#": "fs",
    "Fortran": "f95",
    "FreeBASIC": "bas",
    "Golfscript": "gs",
    "Go": "go",
    "Haskell": "hs",
    "Haxe": "hx",
    "INTERCAL": "i",
    "Java": "java",
    "Kotlin": "kt",
    "LOLCODE": "lol",
    "Lua": "lua",
    "Minecraft": "mca",
    "Nemerle": "n",
    "Nimrod": "nim",
    "node.js": "js",
    "Objective-C++": "mm",
    "Objective-C": "m",
    "OCaml": "ml",
    "Pascal": "pas",
    "Perl": "pl",
    "PHP": "php",
    "Pike": "pike",
    "PyPy": "py",
    "Python": "py",
    "Rhino": "js",
    "Ruby": "rb",
    "Rust": "rs",
    "Scala": "scala",
    "Scheme": "scm",
    "sed": "sed",
    "Swift": "swift",
    "SystemVerilog": "sv",
    "Tcl": "tcl",
    "Text": "txt",
    "TypeScript": "ts",
    "VB.NET": "vb",
    "Visual Basic": "vb",
    "Whitespace": "ws",
}

/** 백준이 표기한 언어의 확장자. 표에 그대로 있으면 그것, 아니면 그 표기의 앞부분과 맞는 가장 긴 이름의 것, 없으면 'txt' */
export function getLanguageExtension(language) {
  if (language in languageExtensions) return languageExtensions[language];

  const match = Object.keys(languageExtensions)
    .filter(key => language.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];

  return match ? languageExtensions[match] : 'txt';
}

/* 채점 현황 표의 결과 칸(data-color)에 백준이 쓰는 값 가운데 이 확장이 가리는 것 */
export const RESULT_CATEGORY = {
  RESULT_PENDING: 'wait',
  RESULT_PENDING_REJUDGE: 'rejudge-wait',
  RESULT_PREPARE_FOR_JUDGE: 'compile',
  RESULT_JUDGING: 'judging',
  RESULT_ACCEPTED: 'ac',
  RESULT_PARTIALLY_ACCEPTED: 'pac',
};

/* state of upload for progress */
export const uploadState = { uploading: false };
