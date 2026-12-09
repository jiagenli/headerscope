import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,cpSync,rmSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {runtimeFiles,runtimeDirectories,stageRuntime,listFiles} from "../tools/runtime-files.mjs";
import {inflateSync} from "node:zlib";

const read = file => readFileSync(new URL("../"+file,import.meta.url));
const manifest = JSON.parse(read("manifest.json"));
test("MV3 入口、权限、资源引用均随包提供",() => {
  assert.equal(manifest.manifest_version,3);
  for (const permission of ["declarativeNetRequest","storage","tabs","tabGroups"]) assert.ok(manifest.permissions.includes(permission));
  assert.ok(!manifest.permissions.includes("webNavigation"));
  assert.deepEqual(manifest.host_permissions,["<all_urls>"]);
  for (const size of [16,32,48,128]) {
    assert.equal(manifest.action.default_icon[size],"icons/icon"+size+"-off.png");
    assert.equal(manifest.icons[size],"icons/icon"+size+".png");
  }
  const html = read(manifest.action.default_popup).toString();
  const files = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  for (const file of [...files,manifest.background.service_worker,...Object.values(manifest.action.default_icon)]) assert.ok(read(file).length);
  assert.ok(html.includes('id="root"'));
  assert.equal(manifest.minimum_chrome_version,"111");
});

test("默认配置与 Header 补全均使用通用 HTTP 示例，产品入口保持精简",async () => {
  const {defaults} = await import("../core/state.js");
  const config = defaults(), [p,q] = config.profiles;
  assert.equal(p.name,"Development"); assert.equal(p.requestHeaders[0].name,"X-Environment");
  assert.equal(p.requestHeaders[0].value,"dev");
  assert.equal(q.name,"CORS Testing"); assert.equal(q.responseHeaders[0].name,"Access-Control-Allow-Origin");
  assert.equal(q.responseHeaders[0].value,"*");
  assert.ok(config.profiles.every(item => !item.enabled && item.groupId === null));
  const source = read("src/components/headers.jsx").toString();
  for (const value of ["X-Environment","X-Api-Key","Authorization","Accept","Accept-Language","Cache-Control",
    "Content-Type","Origin","Access-Control-Allow-Origin","Access-Control-Expose-Headers","User-Agent"]) {
    assert.ok(source.includes('"'+value+'"'));
  }
});
test("明暗两套 PNG 签名、IHDR、RGBA 像素与四档尺寸可解码且明暗颜色有区别",() => {
  for (const size of [16,32,48,128]) {
    for (const file of [manifest.icons[size],manifest.action.default_icon[size]]) {
      const data = read(file);
      assert.equal(data.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
      assert.equal(data.toString("ascii",12,16),"IHDR");
      assert.equal(data.readUInt32BE(16),size); assert.equal(data.readUInt32BE(20),size);
      assert.equal(data[24],8); assert.equal(data[25],6);
      const parts = [];
      for (let off=8;off<data.length;) {
        const len=data.readUInt32BE(off), type=data.toString("ascii",off+4,off+8);
        assert.ok(off+len+12<=data.length);
        if (type==="IDAT") parts.push(data.subarray(off+8,off+8+len));
        off+=len+12;
      }
      const raw = inflateSync(Buffer.concat(parts));
      assert.equal(raw.length,(1+size*4)*size); assert.equal(raw[4],0);
      const pixel = (x,y) => {
        const offset = Math.floor(y*size)*(1+4*size) + 1 + Math.floor(x*size)*4;
        return [...raw.subarray(offset,offset+4)];
      };
      const off = file === manifest.action.default_icon[size];
      const ink = off ? [203,213,225,255] : [255,255,255,255];
      const high = pixel(.30,.18), low = pixel(.60,.85);
      assert.ok(high.every((channel,i) => i === 3 || channel > low[i]),"diagonal gradient");
      assert.equal(low[3],255);
      assert.ok(off ? low[2]-low[0] < 50 : low[2]-low[0] > 160,"state contrast");
      let solidInk = 0, softenedEdges = 0;
      for (let y=0; y<size; y++) {
        for (let x=0; x<size; x++) {
          const rgba = pixel(x/size,y/size);
          if (rgba.every((v,i) => v === ink[i])) solidInk++;
          if (rgba[3] > 0 && rgba[3] < 255) softenedEdges++;
        }
      }
      assert.ok(solidInk >= 16,"glyph survives at toolbar size");
      assert.ok(softenedEdges > 0,"antialiased outer silhouette");
    }
  }
});


test("安装入口和模块 Worker 资源可由扩展根目录完整解析",() => {
  assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
  const html=read("index.html").toString(), seen=new Set();
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const src=read(file).toString(), base=new URL(file,"https://extension.test/");
    const imports=[...src.matchAll(/(?:from\s+|new URL\()"(\.\.?\/[^"]+\.js)"/g)];
    for (const [,path] of imports) visit(new URL(path,base).pathname.slice(1));
  }
  visit(manifest.background.service_worker);
  visit(html.match(/<script type="module" src="([^"]+)"/)[1]);
  visit("core/tester-worker.js");
  for (const file of ["core/filters.js","core/paste.js","core/tester-worker.js"]) assert.ok(seen.has(file),file);
  assert.ok(read("build/ui.js").toString().includes("core/tester-worker.js"));
  assert.ok(read("build/ui.css").length);
});

test("发布元数据、弹窗、下载文件名和连接端口使用同一品牌",() => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(manifest.name,"HeaderScope");
  assert.equal(pkg.name,"headerscope");
  assert.equal(pkg.version,manifest.version);
  assert.equal(pkg.license,"MIT");
  assert.deepEqual(new Set(manifest.permissions),new Set([
    "declarativeNetRequest","declarativeNetRequestFeedback","tabs","storage","tabGroups"
  ]));
  const html = read("index.html").toString();
  assert.ok(html.includes("<title>HeaderScope</title>"));
  assert.ok(read("src/App.jsx").toString().includes("<strong>HeaderScope</strong>"));
  assert.equal(manifest.action.default_title,"HeaderScope · 当前页未启用");
  const ui = read("src/App.jsx").toString();
  assert.ok(ui.includes('"headerscope-profiles.json"'));
  assert.ok(read("src/use-extension.js").toString().includes('connect({ name: "headerscope" })'));
  assert.ok(read("background.js").toString().includes('port.name !== "headerscope"'));
});

test("新建 Profile 默认使用蓝色，已有颜色在存储和原生备份中保留",async () => {
  const {colors,defaults,edit,normalizeBook,exportConfig,importConfig} = await import("../core/state.js");
  assert.equal(Object.keys(colors)[0],"blue");
  assert.equal(colors.blue,"#2563eb");
  const config = edit(defaults(),{type:"create",name:"QA"},[]);
  assert.equal(config.profiles.at(-1).color,"blue");
  for (const color of ["orange","purple","green","blue","pink","yellow"]) {
    config.profiles[0].color = color;
    assert.equal(normalizeBook({current:config}).current.profiles[0].color,color);
    assert.equal(importConfig(exportConfig(config)).profiles[0].color,color);
  }
});

const root = fileURLToPath(new URL("../",import.meta.url));
test("发布清单覆盖入口静态可达的全部运行时文件与 8 个固定图标，且不含多余文件",() => {
  const seen = new Set([manifest.background.service_worker,"index.html","core/tester-worker.js"]);
  const queue = [...seen];
  while (queue.length) {
    const file = queue.pop(), base = new URL(file,"https://extension.test/");
    if (!file.endsWith(".js")) continue;
    for (const [,path] of read(file).toString().matchAll(/(?:from\s+|new URL\()"(\.\.?\/[^"]+\.js)"/g)) {
      const next = new URL(path,base).pathname.slice(1);
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  const reachableCore = [...seen].filter(file => file.startsWith("core/")).sort();
  assert.deepEqual(runtimeFiles.filter(file => file.startsWith("core/")).sort(),reachableCore);
  const icons = [16,32,48,128].flatMap(size => [`icons/icon${size}.png`,`icons/icon${size}-off.png`]).sort();
  assert.deepEqual(runtimeFiles.filter(file => file.startsWith("icons/")).sort(),icons);
  assert.equal(icons.length,8);
  assert.deepEqual(runtimeFiles.filter(file => !file.includes("/")).sort(),["LICENSE","background.js","index.html","manifest.json"]);
  assert.deepEqual(runtimeDirectories,["build"]);
  assert.ok(!runtimeFiles.some(file => /render-scheduler/.test(file)));
});

test("暂存目录只含运行时清单文件，core 与 icons 里的杂散文件不会进入发布包",() => {
  const fixture = mkdtempSync(join(tmpdir(),"headerscope-pack-"));
  try {
    for (const file of [...runtimeFiles,"build/ui.js","build/ui.css"]) {
      mkdirSync(join(fixture,file,".."),{recursive:true});
      cpSync(join(root,file),join(fixture,file),{recursive:true});
    }
    writeFileSync(join(fixture,"core/local-note.txt"),"private");
    writeFileSync(join(fixture,"core/render-scheduler.js"),"export {}");
    writeFileSync(join(fixture,"icons/draft.png"),"x");
    const staged = stageRuntime(fixture,join(fixture,"dist/stage"));
    assert.deepEqual(staged,[...runtimeFiles,"build/ui.css","build/ui.js"].sort());
    assert.ok(readdirSync(join(fixture,"dist/stage/core")).every(name => !/note|scheduler/.test(name)));
    assert.deepEqual(listFiles(join(fixture,"dist/stage/icons")).length,8);
    rmSync(join(fixture,"core/state.js"));
    assert.throws(() => stageRuntime(fixture,join(fixture,"dist/stage2")),/Missing required runtime entry: core\/state\.js/);
  } finally { rmSync(fixture,{recursive:true,force:true}); }
});
