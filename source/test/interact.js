const { launch, openPdf, savedBytes } = require('./harness');
let fails = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };

(async () => {
  const { browser, page, errors } = await launch({ width: 1200, height: 1500 });
  await openPdf(page, __dirname + '/sample.pdf');
  const pb = await page.locator('.page').nth(0).boundingBox();
  const at = (fx, fy) => [pb.x + fx * pb.width, pb.y + fy * pb.height];
  const objs = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__pdfnotes.S.pages[0].objects)));
  const drag = async ([x1, y1], [x2, y2], mods = []) => {
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(x1, y1); await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 4 });
    await page.mouse.up();
    for (const m of mods) await page.keyboard.up(m);
  };

  // --- text: create, commit, re-edit with double click ---
  await page.keyboard.press('t');
  await page.mouse.click(...at(0.2, 0.6));
  await page.keyboard.type('Alpha');
  await page.keyboard.press('Escape');
  let o = await objs();
  check('text created', o.length === 1 && o[0].type === 'text' && o[0].text === 'Alpha', JSON.stringify(o[0] && { w: o[0].w.toFixed(1), h: o[0].h.toFixed(1) }));
  const tg = await page.locator('g.obj text').first().boundingBox();
  await page.mouse.dblclick(tg.x + tg.width / 2, tg.y + tg.height / 2);
  await page.keyboard.press('End');
  await page.keyboard.type(' Beta');
  await page.mouse.click(...at(0.8, 0.9)); // click elsewhere -> commit
  o = await objs();
  check('text re-edited via double-click', o[0].text === 'Alpha Beta', o[0].text);

  // --- empty text is discarded ---
  await page.keyboard.press('t');
  await page.mouse.click(...at(0.5, 0.3));
  await page.keyboard.press('Escape');
  o = await objs();
  check('empty text removed', o.length === 1);

  // --- scale text with corner handle ---
  await page.evaluate((id) => window.__pdfnotes.select(0, id), o[0].id);
  const se = await page.locator('[data-handle="se"]').boundingBox();
  const size0 = o[0].size;
  await drag([se.x + se.width / 2, se.y + se.height / 2], [se.x + 80, se.y + 40]);
  o = await objs();
  check('text scales with handle', o[0].size > size0 * 1.5, `size ${size0} -> ${o[0].size}`);

  // --- bold / italic toggles + family ---
  await page.click('#pBold');
  await page.selectOption('#pFamily', 'serif');
  o = await objs();
  check('bold + serif applied', o[0].bold === true && o[0].family === 'serif');

  // --- bold shortcut while text selected (focus must not be in an input) ---
  await page.mouse.click(...at(0.8, 0.9));      // deselect
  await page.evaluate((id) => window.__pdfnotes.select(0, id), o[0].id);
  await page.keyboard.press('Control+i');
  o = await objs();
  check('Ctrl+I toggles italic', o[0].italic === true);

  // --- line + endpoint drag, shift snap ---
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(at(0.1, 0.2), at(0.4, 0.3));
  o = await objs();
  const line = o.find((x) => x.type === 'line');
  check('line created', !!line && Math.hypot(line.x2 - line.x1, line.y2 - line.y1) > 100);
  const p2 = await page.locator('[data-handle="p2"]').boundingBox();
  await drag([p2.x + p2.width / 2, p2.y + p2.height / 2], [p2.x + 90, p2.y + 90], ['Shift']);
  o = await objs();
  const l2 = o.find((x) => x.type === 'line');
  const ang = Math.atan2(l2.y2 - l2.y1, l2.x2 - l2.x1) * 180 / Math.PI;
  check('endpoint drag with Shift snaps to 15 degrees', Math.abs(ang / 15 - Math.round(ang / 15)) < 0.02, `angle ${ang.toFixed(2)}`);
  await page.check('#pArrowEnd');
  o = await objs();
  check('arrow head toggle', o.find((x) => x.type === 'line').arrowEnd === true);

  // --- rectangle: create by single click (default size), square with Shift ---
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(...at(0.7, 0.2));
  o = await objs();
  const rClick = o.filter((x) => x.shape === 'rect');
  check('single click creates default-size rectangle', rClick.length === 1 && rClick[0].w === 110);
  await page.keyboard.press('r');
  await drag(at(0.1, 0.4), at(0.3, 0.45), ['Shift']);
  o = await objs();
  const sq = o.filter((x) => x.shape === 'rect')[1];
  check('Shift draws a square', sq && Math.abs(sq.w - sq.h) < 0.5, sq && `${sq.w.toFixed(1)}x${sq.h.toFixed(1)}`);

  // --- rotate with Shift snaps to 15 ---
  const rot = await page.locator('[data-handle="rot"]').boundingBox();
  await drag([rot.x + rot.width / 2, rot.y + rot.height / 2], [rot.x + 100, rot.y + 30], ['Shift']);
  o = await objs();
  const rr = o.filter((x) => x.shape === 'rect')[1];
  check('rotate with Shift snaps to 15 degrees', Math.abs(rr.rot / 15 - Math.round(rr.rot / 15)) < 0.01, `rot ${rr.rot}`);

  // --- resize rotated rect: opposite corner must stay put ---
  const before = await page.evaluate((id) => {
    const { M, S } = window.__pdfnotes; const o = S.pages[0].objects.find((x) => x.id === id);
    return M.apply(M.objectMatrix(o), 0, 0); // page position of top-left corner (fixed point when dragging se)
  }, rr.id);
  const se2 = await page.locator('[data-handle="se"]').boundingBox();
  await drag([se2.x + se2.width / 2, se2.y + se2.height / 2], [se2.x + 50, se2.y + 70]);
  const after = await page.evaluate((id) => {
    const { M, S } = window.__pdfnotes; const o = S.pages[0].objects.find((x) => x.id === id);
    return { tl: M.apply(M.objectMatrix(o), 0, 0), w: o.w, h: o.h };
  }, rr.id);
  check('resizing a rotated shape keeps the opposite corner fixed', Math.hypot(after.tl[0] - before[0], after.tl[1] - before[1]) < 0.5,
    `moved ${Math.hypot(after.tl[0] - before[0], after.tl[1] - before[1]).toFixed(3)}pt, size ${after.w.toFixed(0)}x${after.h.toFixed(0)}`);

  // --- duplicate, order, delete, nudge ---
  const n0 = (await objs()).length;
  await page.keyboard.press('Control+d');
  check('Ctrl+D duplicates', (await objs()).length === n0 + 1);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Delete');
  check('Delete removes', (await objs()).length === n0);
  await page.evaluate(() => window.__pdfnotes.undo());
  check('undo restores deleted', (await objs()).length === n0 + 1);

  // --- copy / paste an object ---
  await page.evaluate(() => { const { S } = window.__pdfnotes; window.__pdfnotes.select(0, S.pages[0].objects.find((x) => x.shape === 'rect').id); });
  // (headless Chrome does not turn Ctrl+C / Ctrl+V keystrokes into clipboard events, so dispatch them)
  await page.evaluate(() => {
    const dt = new DataTransfer();
    const ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    window.__lastClipText = dt.getData('text/plain');
  });
  check('copy event marks clipboard', (await page.evaluate(() => window.__lastClipText)) === '[Notes object]');
  await page.mouse.move(...at(0.6, 0.85));
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData('text/plain', '[Notes object]');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const n2 = (await objs()).length;
  check('Ctrl+C / Ctrl+V of an object pastes a copy', n2 === n0 + 2, `count ${n2}`);

  // --- real paste event with an image file ---
  await page.mouse.move(...at(0.5, 0.5));
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 80;
    c.getContext('2d').fillStyle = '#4caf50'; c.getContext('2d').fillRect(0, 0, 120, 80);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'x.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(300);
  o = await objs();
  const im = o.filter((x) => x.type === 'image');
  check('paste event with image file inserts an image', im.length === 1, `w=${im[0] && im[0].w}`);

  // --- paste plain text creates a text box ---
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData('text/plain', 'pasted from elsewhere');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  o = await objs();
  check('paste plain text creates a text box', o.some((x) => x.type === 'text' && x.text === 'pasted from elsewhere'));

  // --- zoom keeps objects aligned; Ctrl+wheel ---
  const before2 = await page.evaluate(() => window.__pdfnotes.S.scale);
  await page.keyboard.press('Control+=');
  const after2 = await page.evaluate(() => window.__pdfnotes.S.scale);
  check('zoom in', after2 > before2);
  await page.keyboard.press('Control+0');

  // --- dirty state, then save ---
  check('document is dirty', await page.evaluate(() => window.__pdfnotes.S.dirty));
  check('save ok', await page.evaluate(() => window.__pdfnotes.cmdSave(false)));
  check('document is clean after save', !(await page.evaluate(() => window.__pdfnotes.S.dirty)));
  await savedBytes(page, '/tmp/pn-interact.pdf');
  await page.screenshot({ path: '/tmp/pn-interact.png' });

  const realErrors = errors.filter((e) => !e.includes('404'));
  check('no console errors', realErrors.length === 0, realErrors.join(' | '));
  console.log(fails ? `\n${fails} FAILED` : '\nall passed');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
