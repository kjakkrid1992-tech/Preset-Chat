export const MAX_ALBUM_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 450 * 1024;
export const PHOTO_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function albumLink(id, base = globalThis.location.href) {
    const url = new URL('./album.html', base);
    url.searchParams.set('id', id);
    return url.href;
}

export function validatePhotoAlbum(album, photos) {
    if (typeof album.businessId !== 'string' || !PHOTO_ID.test(album.businessId) || !album.title?.trim() || album.title.length > 120 ||
        !album.businessName?.trim() || album.businessName.length > 512 ||
        typeof album.unit !== 'string' || album.unit.length > 120 ||
        typeof album.published !== 'boolean' || !photos.length || photos.length > MAX_ALBUM_PHOTOS ||
        new Set(photos.map(item => item.id)).size !== photos.length) {
        throw new RangeError('Invalid photo album');
    }
    if (photos.some(item => typeof item.id !== 'string' || !PHOTO_ID.test(item.id) || item.file.type !== 'image/jpeg' ||
        !item.file.size || item.file.size > MAX_PHOTO_BYTES)) throw new TypeError('Invalid image file');
}

function loadImage(url) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new TypeError('Image could not be opened'));
        image.src = url;
    });
}

export async function preparePhoto(source) {
    const url = URL.createObjectURL(source);
    try {
        const image = await loadImage(url);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false });
        let scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
        for (const quality of [0.86, 0.76, 0.69, 0.64, 0.60]) {
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
            if (blob && blob.size && blob.size <= MAX_PHOTO_BYTES) {
                const id = crypto.randomUUID();
                return { id, file: new File([blob], id + '.jpg', { type: 'image/jpeg' }) };
            }
            scale *= 0.85;
        }
        throw new RangeError('Could not reduce photo size');
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function canSharePhotos(files, device = navigator) {
    return Boolean(files.length && device.share && device.canShare?.({ files }));
}

export function sharePhotos(files, device = navigator) {
    // Call from the click handler with already loaded files so user activation remains valid.
    if (!canSharePhotos(files, device)) return Promise.reject(new TypeError('File sharing is unavailable'));
    return device.share({ files });
}

export function connectPhotoAlbums(db, api) {
    const { collection, doc, getDocFromServer, getDocsFromServer, query, where, runTransaction, Bytes } = api;
    const albums = collection(db, 'photoAlbums');
    const photoRef = (album, id) => doc(album, 'albumPhotos', id);
    const readAlbum = snapshot => snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null;

    async function list(businessId) {
        const snapshot = await getDocsFromServer(query(albums, where('businessId', '==', businessId)));
        return snapshot.docs.map(readAlbum).sort((a, b) => a.title.localeCompare(b.title, 'th'));
    }

    async function read(id) {
        if (typeof id !== 'string' || !PHOTO_ID.test(id)) return null;
        return readAlbum(await getDocFromServer(doc(albums, id)));
    }

    async function loadPhotos(album) {
        const snapshots = await Promise.all(album.photoIds.map(id => getDocFromServer(photoRef(doc(albums, album.id), id))));
        return snapshots.map((snapshot, index) => {
            if (!snapshot.exists()) throw new Error('The photo set has changed');
            const data = snapshot.data().data.toUint8Array();
            return { id: snapshot.id, file: new File([data], 'photo-' + String(index + 1).padStart(2, '0') + '.jpg', { type: 'image/jpeg' }) };
        });
    }

    async function save(album, photos) {
        validatePhotoAlbum(album, photos);
        const albumRef = album.id ? doc(albums, album.id) : doc(albums);
        const photoIds = photos.map(item => item.id);
        const previous = album.photoIds ?? [];
        const newPhotos = await Promise.all(photos.filter(item => !previous.includes(item.id)).map(async item =>
            [photoRef(albumRef, item.id), Bytes.fromUint8Array(new Uint8Array(await item.file.arrayBuffer()))]));
        const update = {
            title: album.title.trim(), unit: album.unit, businessId: album.businessId, businessName: album.businessName,
            published: album.published, photoIds, revision: (album.revision ?? 0) + 1
        };
        await runTransaction(db, async transaction => {
            if (album.id) {
                const existing = await transaction.get(albumRef);
                if (!existing.exists() || existing.data().revision !== album.revision) {
                    throw new Error('The album has changed');
                }
            }
            transaction.set(albumRef, update);
            newPhotos.forEach(([ref, data]) => transaction.set(ref, { data }));
            previous.filter(id => !photoIds.includes(id)).forEach(id => transaction.delete(photoRef(albumRef, id)));
        });
        return { ...update, id: albumRef.id };
    }

    return { list, read, loadPhotos, save };
}
