import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReplyDrafts } from '../reply-drafts.mjs';

function storage() {
    const entries = new Map();
    return {
        get length() { return entries.size; },
        key(index) { return [...entries.keys()][index] ?? null; },
        getItem(key) { return entries.get(key) ?? null; },
        setItem(key, value) { entries.set(key, value); },
        removeItem(key) { entries.delete(key); }
    };
}

test('reply, booking and slip drafts are scoped to their business and template', () => {
    const drafts = createReplyDrafts(storage());
    drafts.write('stay', 'preset', { text: 'ข้อความ A' }, 'price');
    drafts.write('tour', 'preset', { text: 'ข้อความ B' }, 'price');
    drafts.write('stay', 'booking', { ci: '2026-12-15' });
    drafts.write('tour', 'slip', { name: 'ชื่อทดสอบ B' });
    assert.equal(drafts.read('stay', 'preset', 'price').text, 'ข้อความ A');
    assert.equal(drafts.read('tour', 'preset', 'price').text, 'ข้อความ B');
    assert.equal(drafts.read('stay', 'preset', 'other'), null);
    assert.equal(drafts.read('stay', 'slip'), null);
    assert.equal(drafts.read('tour', 'booking'), null);
});

test('legacy slip retains its business when a teammate opens another business first', () => {
    const state = storage();
    const now = 1000;
    state.setItem('slipFormState', JSON.stringify({ biz: 'stay', name: 'ชื่อทดสอบ A', ts: now }));
    const drafts = createReplyDrafts(state, () => now);
    drafts.migrate('slipFormState', 'tour', 'slip');
    assert.equal(drafts.read('stay', 'slip').name, 'ชื่อทดสอบ A');
    assert.equal(drafts.read('tour', 'slip'), null);
    assert.equal(state.getItem('slipFormState'), null);
});

test('expired draft data is removed without touching other settings', () => {
    const state = storage();
    let now = 1000;
    const drafts = createReplyDrafts(state, () => now);
    drafts.write('stay', 'slip', { name: 'ชื่อทดสอบ' });
    state.setItem('appTheme', 'dark');
    now += 24 * 60 * 60 * 1000;
    drafts.cleanExpired();
    assert.equal(drafts.read('stay', 'slip'), null);
    assert.equal(state.length, 1);
    assert.equal(state.getItem('appTheme'), 'dark');
});
