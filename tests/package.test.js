import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {inflateSync} from "node:zlib";

const read = file => readFileSync(new URL("../"+file,import.meta.url));
const manifest = JSON.parse(read("manifest.json"));
test("MV3 入口、权限、资源引用均随包提供",() => {
  assert.equal(manifest.manifest_version,3);
  for (const permission of ["declarativeNetRequest","storage","tabs","webNavigation"]) assert.ok(manifest.permissions.includes(permission));
  assert.ok(!manifest.permissions.includes("tabGroups"));
  assert.deepEqual(manifest.host_permissions,["<all_urls>"]);
  for (const size of [16,32,48,128]) {
    assert.equal(manifest.action.default_icon[size],"icons/icon"+size+"-off.png");
    assert.equal(manifest.icons[size],"icons/icon"+size+".png");
  }
  const html = read(manifest.action.default_popup).toString();
  const files = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  for (const file of [...files,manifest.background.service_worker,...Object.values(manifest.action.default_icon)]) assert.ok(read(file).length);
  for (const match of read("ui.js").toString().matchAll(/\$\("([^"]+)"\)/g)) assert.ok(html.includes('id="'+match[1]+'"'),match[1]);
});

test("默认配置与 Header 补全均使用通用 HTTP 示例，产品入口保持精简",async () => {
  const {defaults} = await import("../core/state.js");
  const config = defaults(), [p,q] = config.profiles;
  assert.equal(p.name,"Development"); assert.equal(p.requestHeaders[0].name,"X-Environment");
  assert.equal(p.requestHeaders[0].value,"dev");
  assert.equal(q.name,"CORS Testing"); assert.equal(q.responseHeaders[0].name,"Access-Control-Allow-Origin");
  assert.equal(q.responseHeaders[0].value,"*");
  assert.ok(config.profiles.every(item => !item.enabled && item.tabIds.length === 0));
  const html = read("index.html").toString();
  assert.deepEqual([...html.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]),[
    "X-Environment","X-Api-Key","Authorization","Accept","Accept-Language","Cache-Control",
    "Content-Type","Origin","Access-Control-Allow-Origin","Access-Control-Expose-Headers","User-Agent"
  ]);
  assert.deepEqual([...html.matchAll(/<button id="([^"]+)"/g)].map(m => m[1]).filter(id =>
    ["open-tab","export","import"].includes(id)),["open-tab","export","import"]);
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
  assert.equal(manifest.version,"1.0.0");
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
  for (const file of ["core/filters.js","core/paste.js","tester.js","core/tester-worker.js"]) assert.ok(seen.has(file),file);
  for (const [,id] of read("tester.js").toString().matchAll(/\bget\("([^"]+)"\)/g)) assert.ok(html.includes('id="'+id+'"'),id);
});

test("发布元数据、弹窗、下载文件名和连接端口使用同一品牌",() => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(manifest.name,"HeaderScope");
  assert.equal(pkg.name,"headerscope");
  assert.equal(pkg.version,manifest.version);
  assert.equal(pkg.license,"MIT");
  assert.deepEqual(new Set(manifest.permissions),new Set([
    "declarativeNetRequest","declarativeNetRequestFeedback","tabs","storage","webNavigation"
  ]));
  const html = read("index.html").toString();
  assert.ok(html.includes("<title>HeaderScope</title>"));
  assert.ok(html.includes("<strong>HeaderScope</strong>"));
  assert.equal(manifest.action.default_title,"HeaderScope · 当前页未启用");
  const ui = read("ui.js").toString();
  assert.ok(ui.includes('"headerscope-profiles.json"'));
  assert.ok(ui.includes('connect({name:"headerscope"})'));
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
