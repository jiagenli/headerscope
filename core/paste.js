import {validName,validValue} from "./rules-compiler.js";

// Tokenize literal shell arguments only. Never evaluate substitutions or read files.
const argumentOptions = new Set([
  "--url","-X","--request","-d","--data","--data-raw","--data-binary","--data-urlencode",
  "-F","--form","--form-string","-A","--user-agent","-b","--cookie","-u","--user",
  "-e","--referer","-o","--output","-w","--write-out","--proxy","-x"
]);
function shellWords(source) {
  const words = [];
  let word = "", quote = "", started = false;
  for (let i=0; i<source.length; i++) {
    const ch = source[i], next = source[i+1];
    if (ch === "\\" && quote !== "'") {
      if (next === "\n") { i++; continue; }
      if (!quote || ['"', "\\", "$", String.fromCharCode(96)].includes(next)) {
        if (next === undefined) throw Error("cURL 转义不完整");
        word += next; i++; started = true; continue;
      }
    }
    if (quote) {
      if (ch === quote) quote = "";
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch; started = true;
    } else if (/\s/.test(ch)) {
      if (started) words.push(word);
      word = ""; started = false;
    } else { word += ch; started = true; }
  }
  if (quote) throw Error("cURL 引号未闭合");
  if (started) words.push(word);
  return words;
}

// curl treats `-H 'Name:'` as "do not send" and `-H 'Name;'` as "send empty".
function curlHeader(arg) {
  const empty = arg.match(/^([^:;\s]+)\s*;\s*$/);
  if (empty) return {name:empty[1],value:"",operation:"set"};
  const remove = arg.match(/^([^:;\s]+)\s*:\s*$/);
  return remove ? {name:remove[1],value:"",operation:"remove"} : null;
}
function headerFrom(line) {
  const colon = line.indexOf(":");
  const name = line.slice(0,colon).trim(), value = line.slice(colon+1).replace(/^[ \t]+|[ \t]+$/g,"");
  if (colon < 1 || !validName(name) || !validValue(value)) throw Error("含无效 Header，请检查名称、冒号和换行");
  return {name,value};
}
export function parseHeaders(source) {
  const text = source.replace(/\r\n/g,"\n").trim();
  const curl = /^(?:curl(?:\.exe)?(?:\s|$)|-H|--header)/i.test(text);
  let lines = text.split("\n");
  if (curl) {
    const args = shellWords(text);
    lines = [];
    for (let i=0; i<args.length; i++) {
      const arg = args[i];
      if (arg === "--") break;
      if (argumentOptions.has(arg)) { i++; continue; }
      if (arg === "-H" || arg === "--header") {
        const value = args[++i];
        if (!value) throw Error("cURL 的 Header 参数为空");
        lines.push(value);
      }
      else if (arg.startsWith("--header=")) lines.push(arg.slice(9));
      else if (arg.startsWith("-H") && arg.length > 2) lines.push(arg.slice(2));
    }
  }
  const rows = [];
  for (const line of lines.filter(l => l.trim())) {
    const special = curl ? curlHeader(line.trim()) : null;
    if (special && validName(special.name)) rows.push(special);
    else rows.push(headerFrom(line));
  }
  if (!rows.length) throw Error("未找到 Header");
  return rows;
}
export function presetRows(side, preset) {
  if (side === "requestHeaders" && preset === "cache") return [
    {name:"Cache-Control",value:"no-cache"},{name:"Pragma",value:"no-cache"}
  ];
  if (side === "requestHeaders" && preset === "id") return [{name:"X-Request-ID",value:crypto.randomUUID()}];
  if (side === "responseHeaders" && preset === "cors") return [
    {name:"Access-Control-Allow-Origin",value:"*"},
    {name:"Access-Control-Allow-Methods",value:"GET, POST, PUT, DELETE, PATCH, OPTIONS"},
    {name:"Access-Control-Allow-Headers",value:"*"}
  ];
  throw Error("未知预设");
}
