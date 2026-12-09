import test from "node:test";
import assert from "node:assert/strict";
import {createRenderScheduler} from "../core/render-scheduler.js";

function harness() {
  let editing = true, paints = 0, now = 0, nextTimer = 0;
  const callbacks = [], timers = new Map();
  const scheduler = createRenderScheduler({render:() => paints++,
    isEditing:() => editing, defer:fn => callbacks.push(fn),
    setTimer(fn,delay) {
      const id = ++nextTimer;
      timers.set(id,{fn,at:now+delay});
      return id;
    },
    clearTimer:id => timers.delete(id)});
  return {scheduler, blur() { editing = false; scheduler.focusOut(); },
    flush() { while (callbacks.length) callbacks.shift()(); },
    advance(ms) {
      now += ms;
      for (const [id,timer] of timers) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
      this.flush();
    },
    get pendingTimers() { return timers.size; },
    get paints() { return paints; }};
}

test("编辑期间仅保留待更新状态，失焦点击按钮的 click 完成前不重绘",() => {
  const h = harness(), s = h.scheduler;
  s.request(); s.request(); h.flush(); assert.equal(h.paints,0);
  s.pointerDown(); h.blur(); h.flush(); assert.equal(h.paints,0);
  s.pointerUp(true); s.request(); h.flush(); assert.equal(h.paints,0);
  let clicked = false;
  s.click(); clicked = true;
  assert.equal(h.paints,0);
  h.flush(); assert.ok(clicked); assert.equal(h.paints,1);
});

test("键盘移出字段、点击空白和取消指针都能刷新待处理快照",() => {
  for (const mode of ["keyboard","blank","cancel"]) {
    const h = harness(); h.scheduler.request();
    if (mode !== "keyboard") h.scheduler.pointerDown();
    h.blur();
    if (mode === "blank") h.scheduler.pointerUp(false);
    if (mode === "cancel") h.scheduler.pointerCancel();
    h.flush(); assert.equal(h.paints,1);
  }
});

test("显式界面动作已重绘后不重复绘制，后续快照可继续刷新",() => {
  const h = harness(); h.scheduler.request(); h.blur(); h.scheduler.painted();
  h.flush(); assert.equal(h.paints,0);
  h.scheduler.request(); h.flush(); assert.equal(h.paints,1);
});

test("松手后没有 click 时，80ms 兜底定时器释放等待并重绘",() => {
  const h = harness(), s = h.scheduler;
  s.request(); s.pointerDown(); h.blur();
  h.advance(200); assert.equal(h.paints,0); assert.equal(h.pendingTimers,0);
  s.pointerUp(true); h.flush(); assert.equal(h.paints,0);
  h.advance(79); assert.equal(h.paints,0);
  h.advance(1); assert.equal(h.paints,1); assert.equal(h.pendingTimers,0);
  s.request(); h.flush(); assert.equal(h.paints,2);
});

test("click 不能清除物理按下状态，下一次按下会撤销旧的兜底定时器",() => {
  const h = harness(), s = h.scheduler;
  s.request(); s.pointerDown(); h.blur(); s.click(); h.flush();
  assert.equal(h.paints,0);
  s.pointerUp(true); assert.equal(h.pendingTimers,1);
  s.pointerDown(); assert.equal(h.pendingTimers,0);
  h.advance(100); assert.equal(h.paints,0);
  s.pointerUp(false); h.flush(); assert.equal(h.paints,1);
});

test("正常 click 和 pointercancel 清除等待 click 的兜底计时",() => {
  for (const finish of ["click","pointerCancel"]) {
    const h = harness(), s = h.scheduler;
    s.request(); s.pointerDown(); h.blur(); s.pointerUp(true);
    assert.equal(h.pendingTimers,1);
    s[finish](); assert.equal(h.pendingTimers,0);
    h.flush(); assert.equal(h.paints,1);
    h.advance(100); assert.equal(h.paints,1);
  }
});
