import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLineMobile, shareLineText } from '../line-share.mjs';

test('LINE controls are available on supported mobile platforms, including iPad desktop mode', () => {
    assert.equal(isLineMobile({ userAgent: 'Mozilla Android', maxTouchPoints: 1 }), true);
    assert.equal(isLineMobile({ userAgent: 'iPhone' }), true);
    assert.equal(isLineMobile({ userAgent: 'Macintosh', maxTouchPoints: 5 }), true);
    assert.equal(isLineMobile({ userAgent: 'Macintosh', maxTouchPoints: 0 }), false);
    assert.equal(isLineMobile({ userAgent: 'Windows', maxTouchPoints: 10 }), false);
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
