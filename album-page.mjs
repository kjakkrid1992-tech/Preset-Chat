import { connectPresetFirebase } from './app-firebase.mjs';
import { connectPhotoAlbums, PHOTO_ID } from './photo-albums.mjs';

const status = document.getElementById('album-status');
const id = new URLSearchParams(location.search).get('id');

async function showAlbum() {
    if (!id || !PHOTO_ID.test(id)) throw new Error('Missing album');
    const { db, firestore } = await connectPresetFirebase();
    const albums = connectPhotoAlbums(db, firestore);
    const album = await albums.read(id);
    if (!album?.published) throw new Error('Album unavailable');
    document.title = album.title;
    document.getElementById('album-title').textContent = album.title;
    document.getElementById('album-business').textContent = album.businessName;
    document.getElementById('album-unit').textContent = album.unit;
    for (const { file } of await albums.loadPhotos(album)) {
        const link = document.createElement('a');
        const image = document.createElement('img');
        link.href = image.src = URL.createObjectURL(file);
        link.target = '_blank';
        link.rel = 'noopener';
        image.alt = album.title;
        link.append(image);
        document.getElementById('album-grid').append(link);
    }
    status.textContent = '';
}

showAlbum().catch(() => { status.textContent = 'เปิดชุดรูปนี้ไม่ได้ กรุณาตรวจสอบลิงก์กับผู้ส่ง'; });
