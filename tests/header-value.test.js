import test from "node:test";
import assert from "node:assert/strict";
import {hasNonAscii,splitValueComment} from "../core/header-value.js";
import {defaults,edit,commit,history,step} from "../core/state.js";

test("非 ASCII 检测覆盖中文、重音和 emoji，ASCII 空白不提示",() => {
  for (const value of ["中文","token 注释","café","token 🧪"]) assert.equal(hasNonAscii(value),true);
  for (const value of ["","token","Bearer abc\tdef"]) assert.equal(hasNonAscii(value),false);
});

test("仅拆分 ASCII token 后的中文说明，不覆盖备注，不猜测纯 ASCII 或单独非 ASCII 值",() => {
  assert.deepEqual(splitValueComment("staging-blue  【QA】中文备注"),{value:"staging-blue",comment:"【QA】中文备注"});
  assert.deepEqual(splitValueComment("token\t说明  ","  "),{value:"token",comment:"说明"});
  for (const value of ["token","token ascii only","中文","café 说明","token café","token 🧪"])
    assert.equal(splitValueComment(value),null);
  assert.equal(splitValueComment("token 说明","已有备注"),null);
});

test("拆分一次原子更新 Value 和 Comment，可一次撤销，拒绝覆盖最新备注",() => {
  const config = defaults(), p = config.profiles[0], row = p.requestHeaders[0];
  row.value = "staging-blue 【QA】中文备注";
  const msg = {type:"splitValueComment",id:p.id,side:"requestHeaders",row:row.id};
  const book = commit(history(config),edit(config,msg,[]));
  assert.equal(book.current.profiles[0].requestHeaders[0].value,"staging-blue");
  assert.equal(book.current.profiles[0].requestHeaders[0].comment,"【QA】中文备注");
  assert.deepEqual(step(book,"undo").current,config);
  row.comment = "已有备注";
  assert.throws(() => edit(config,msg,[]),/没有可拆分/);
});
