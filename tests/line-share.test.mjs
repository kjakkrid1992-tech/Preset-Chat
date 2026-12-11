import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLineMobile, lineShareMode, shareLineText } from '../line-share.mjs';

test('LINE controls are available on supported mobile platforms, including iPad desktop mode', () => {
    assert.equal(isLineMobile({ userAgent: 'Mozilla Android', maxTouchPoints: 1 }), true);
    assert.equal(isLineMobile({ userAgent: 'iPhone' }), true);
    assert.equal(isLineMobile({ userAgent: 'Macintosh', maxTouchPoints: 5 }), true);
    assert.equal(isLineMobile({ userAgent: 'Macintosh', maxTouchPoints: 0 }), false);
    assert.equal(isLineMobile({ userAgent: 'Windows', maxTouchPoints: 10 }), false);
    assert.equal(lineShareMode({ userAgent: 'Android' }), 'sheet');
    assert.equal(lineShareMode({ userAgent: 'Linux desktop', userAgentData: { platform: 'Android' } }), 'sheet');
    assert.equal(lineShareMode({ userAgent: 'iPhone' }), 'link');
});

test('direct LINE links preserve Thai text, emoji, newlines, and special characters', async () => {
    const draft = 'ข้อความ A&B + 🍋\nhttps://example.test/?foo=bar';
    let opened;
    const result = await shareLineText(draft, { openLine: url => { opened = url; } });
    assert.equal(result, 'line');
    const url = new URL(opened);
    assert.equal(url.origin + url.pathname, 'https://line.me/R/share');
    assert.equal(url.searchParams.get('text'), draft);
});

test('slips use native text sharing with no content in a URL', async () => {
    const draft = 'ชื่อลูกค้าทดสอบ\nเบอร์โทร 0000000000';
    const result = await shareLineText(draft, {
        privateDraft: true, openLine: () => assert.fail('a slip must not become a URL'),
        nativeShare: async data => assert.deepEqual(data, { text: draft })
    });
    assert.equal(result, 'native');
});

test('unavailable native share falls back to the clipboard', async () => {
    const result = await shareLineText('test slip', {
        privateDraft: true, nativeShare: async () => { throw new Error(); },
        copy: async text => text === 'test slip'
    });
    assert.equal(result, 'copied');
});

test('cancelling the native share does not copy the draft', async () => {
    const result = await shareLineText('test slip', {
        privateDraft: true, nativeShare: async () => { throw new DOMException('Cancelled', 'AbortError'); },
        copy: () => assert.fail('cancellation should leave the clipboard alone')
    });
    assert.equal(result, 'cancelled');
});

test('long drafts avoid a large LINE URL and placeholder previews do not share', async () => {
    const draft = 'ทดสอบ'.repeat(600);
    const options = {
        openLine: () => assert.fail('do not open a URL'),
        copy: async text => text === draft
    };
    assert.equal(await shareLineText(draft, options), 'copied');
    assert.equal(await shareLineText(' ... ', options), 'empty');
    assert.equal(await shareLineText('', options), 'empty');
});

test('Android sends each fresh draft as text to the device chooser without opening a URL', async () => {
    const share = [];
    const options = {
        preferShareSheet: true,
        openLine: () => assert.fail('Android must not open a URL'),
        nativeShare: async value => share.push(value)
    };
    const drafts = ['ข้อความหนึ่ง', 'ข้อความสอง\nสองบรรทัด', 'ข้อความสาม & +', 'ข้อความสี่'];
    for (const draft of drafts) assert.equal(await shareLineText(draft, options), 'native');
    assert.deepEqual(share, drafts.map(text => ({ text })));
});

test('a busy or cancelled Android chooser leaves the clipboard alone and permits later sharing', async () => {
    const outcomes = ['InvalidStateError', 'AbortError', null];
    const options = {
        preferShareSheet: true,
        openLine: () => assert.fail('Android must not open a URL'),
        nativeShare: async () => {
            const error = outcomes.shift();
            if (error) throw new DOMException('Test', error);
        },
        copy: () => assert.fail('busy or cancelled share must not change the clipboard')
    };
    assert.equal(await shareLineText('ข้อความทดสอบ', options), 'busy');
    assert.equal(await shareLineText('ข้อความทดสอบ', options), 'cancelled');
    assert.equal(await shareLineText('กดครั้งถัดไป', options), 'native');
});

test('Android with no native share uses the clipboard without a URL', async () => {
    const copied = [];
    const options = {
        preferShareSheet: true,
        openLine: () => assert.fail('Android must not open a fallback web link'),
        copy: async value => { copied.push(value); return true; }
    };
    assert.equal(await shareLineText('ข้อความแรก', options), 'copied');
    assert.equal(await shareLineText('ข้อความถัดไป', options), 'copied');
    assert.deepEqual(copied, ['ข้อความแรก', 'ข้อความถัดไป']);
});
