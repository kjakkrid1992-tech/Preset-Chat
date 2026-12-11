import test from 'node:test';
import assert from 'node:assert/strict';
import { albumLink, canSharePhotos, MAX_ALBUM_PHOTOS, MAX_PHOTO_BYTES, sharePhotos, validatePhotoAlbum } from '../photo-albums.mjs';

const album = { businessId: 'hotel-a', businessName: 'ที่พัก A', title: 'ห้องชั้น 1', unit: 'ชั้น 1', published: false };
const photo = (id, size = 32, type = 'image/jpeg') => ({ id, file: new File([new Uint8Array(size)], 'photo.jpg', { type }) });

test('album takes a deliberate, bounded set of distinct compressed image files', () => {
    assert.doesNotThrow(() => validatePhotoAlbum(album, [photo('a'), photo('b')]));
    assert.throws(() => validatePhotoAlbum(album, []));
    assert.throws(() => validatePhotoAlbum(album, [photo('a'), photo('a')]));
    assert.throws(() => validatePhotoAlbum(album, [photo('a', MAX_PHOTO_BYTES + 1)]));
    assert.throws(() => validatePhotoAlbum(album, [photo('a', 32, 'text/html')]));
    assert.throws(() => validatePhotoAlbum(album, Array.from({ length: MAX_ALBUM_PHOTOS + 1 }, (_, i) => photo(String(i)))));
});

test('the chooser receives only the selected file objects in each share', async () => {
    const files = [photo('a').file, photo('c').file];
    const calls = [];
    const device = {
        canShare: data => Boolean(data.files?.length),
        share: async data => { calls.push(data); }
    };
    await sharePhotos(files, device);
    await sharePhotos(files.slice(0, 1), device);
    assert.deepEqual(calls, [{ files }, { files: files.slice(0, 1) }]);
    assert.equal(canSharePhotos(files, { canShare: () => true }), false);
    await assert.rejects(() => sharePhotos(files, { share: () => {}, canShare: () => false }), TypeError);
});

test('album links stay on the Preset-Chat origin and subpath', () => {
    const url = new URL(albumLink('room/with?reserved', 'https://example.test/Preset-Chat/?preview=1'));
    assert.equal(url.origin, 'https://example.test');
    assert.equal(url.pathname, '/Preset-Chat/album.html');
    assert.equal(url.searchParams.get('id'), 'room/with?reserved');
    assert.equal(url.searchParams.has('preview'), false);
});
