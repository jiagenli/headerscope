// Keep an asynchronous snapshot from removing a control before its click fires.
export function createRenderScheduler({render, isEditing, defer, setTimer = setTimeout, clearTimer = clearTimeout}) {
  let dirty = false, pressing = false, awaitingClick = false, scheduled = false, clickTimer;
  function clearAwaitingClick() {
    clearTimer(clickTimer);
    clickTimer = undefined;
    awaitingClick = false;
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    defer(() => {
      scheduled = false;
      if (dirty && !pressing && !awaitingClick && !isEditing()) {
        dirty = false;
        render();
      }
    });
  }
  return {
    request() { dirty = true; schedule(); },
    painted() { dirty = false; },
    pointerDown() {
      pressing = true;
      clearAwaitingClick();
    },
    pointerUp(awaitClick) {
      pressing = false;
      clearAwaitingClick();
      awaitingClick = awaitClick;
      if (awaitClick) clickTimer = setTimer(() => {
        clickTimer = undefined;
        awaitingClick = false;
        schedule();
      },80);
      schedule();
    },
    click() { clearAwaitingClick(); schedule(); },
    pointerCancel() {
      pressing = false;
      clearAwaitingClick();
      schedule();
    },
    focusOut: schedule
  };
}
