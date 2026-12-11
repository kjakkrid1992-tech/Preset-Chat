import { albumLink, canSharePhotos, MAX_ALBUM_PHOTOS, preparePhoto, sharePhotos } from './photo-albums.mjs';

export function wirePhotoAlbumTools({ store, businesses, currentBusiness, canManage, canRead, say, copy, t }) {
    const $ = id => document.getElementById(id);
    const dialog = $('photo-dialog');
    const editor = $('photo-editor');
    const filesInput = $('photo-files');
    const picker = $('photo-business');
    const grid = $('photo-grid');
    const status = $('photo-status');
    const share = $('photo-share');
    const download = $('photo-download');
    const copyLink = $('photo-copy-link');
    const name = $('photo-name');
    const unit = $('photo-unit');
    const makePublic = $('photo-publish');
    const gallery = $('photo-list');
    let album;
    let photos = [];
    let selected = new Set();
    let writing = false;
    let managing = false;
    let generation = 0;
    const urls = [];

    function business(id) {
        return businesses().find(entry => entry.id === id);
    }

    function businessName(entry) {
        return t(entry.nameTH, entry.nameEN || entry.nameTH);
    }

    function label() {
        const labels = {
            'photo-close': ['ปิด', 'Close'], 'photo-back': ['← กลับไปชุดรูป', '← Back to albums'],
            'photo-new': ['สร้างชุดรูป', 'New album'], 'photo-share': ['แชร์รูปไป LINE', 'Share photos to LINE'],
            'photo-download': ['ดาวน์โหลดรูปที่เลือก', 'Download selected photos'],
            'photo-copy-link': ['คัดลอกลิงก์ทั้งอัลบั้ม', 'Copy entire album link'], 'photo-save': ['บันทึกชุดรูป', 'Save album'],
            'photo-name-label': ['ชื่อชุดรูป', 'Album name'], 'photo-unit-label': ['ยูนิตหรือห้อง', 'Unit or room'],
            'photo-publish-label': ['เปิดลิงก์ให้ลูกค้าดูรูป', 'Allow customers to open the album link'],
            'photo-files-label': ['เลือกรูปเพิ่ม', 'Add photos'], 'photo-business-label': ['ธุรกิจ', 'Business']
        };
        for (const [id, pair] of Object.entries(labels)) $(id).textContent = t(...pair);
    }

    function updateActions() {
        const visiblePhotos = photos.filter(item => selected.has(item.id)).map(item => item.file);
        share.hidden = managing || !visiblePhotos.length || !document.body.hasAttribute('data-line-mobile');
        download.hidden = managing || !visiblePhotos.length;
        copyLink.hidden = managing || !album?.published;
        $('photo-save').disabled = writing || !canManage();
        filesInput.disabled = writing;
    }

    function renderPhotos() {
        for (const url of urls.splice(0)) URL.revokeObjectURL(url);
        const fragments = photos.map((item, index) => {
            const figure = document.createElement('figure');
            const src = URL.createObjectURL(item.file);
            urls.push(src);
            const img = document.createElement('img');
            img.src = src;
            img.alt = t('รูปที่ ', 'Photo ') + (index + 1);
            const option = document.createElement(managing ? 'button' : 'label');
            if (managing) {
                option.type = 'button';
                option.className = 'reply-control btn-outline';
                option.textContent = t('เอารูปออก', 'Remove photo');
                option.disabled = writing;
                option.addEventListener('click', () => {
                    if (writing) return;
                    photos = photos.filter(photo => photo.id !== item.id);
                    renderPhotos();
                });
            } else {
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.checked = selected.has(item.id);
                check.addEventListener('change', () => {
                    if (check.checked) selected.add(item.id);
                    else selected.delete(item.id);
                    updateActions();
                });
                option.append(check, img.alt);
            }
            figure.append(img, option);
            if (!managing) {
                const link = document.createElement('a');
                link.href = src;
                link.download = 'photo-' + (index + 1) + '.jpg';
                link.textContent = t('ดาวน์โหลดรูปนี้', 'Download photo');
                figure.append(link);
            }
            return figure;
        });
        grid.replaceChildren(...fragments);
        updateActions();
    }

    function showTitle(title, subtitle = '') {
        $('photo-heading').textContent = title;
        $('photo-context').textContent = subtitle;
    }

    function showEditor() {
        editor.hidden = false;
        name.value = album.title || '';
        makePublic.checked = Boolean(album.published);
        const current = business(album.businessId);
        unit.replaceChildren(new Option(t('ภาพรวมที่พัก', 'Property overview'), ''),
            ...(current?.units || []).map(entry => new Option(t(entry.nameTH, entry.nameEN || entry.nameTH), entry.code)));
        if (album.unit && ![...unit.options].some(option => option.textContent === album.unit)) {
            unit.add(new Option(album.unit, album.unit));
        }
        unit.value = album.unit || '';
        // Preserve the human-readable unit name in public albums.
        if (album.unit) {
            const match = [...unit.options].find(option => option.textContent === album.unit);
            if (match) unit.value = match.value;
        }
        renderPhotos();
    }

    async function openAlbum(item) {
        const current = ++generation;
        album = item;
        photos = [];
        selected = new Set();
        gallery.replaceChildren();
        showTitle(item.title || t('สร้างชุดรูป', 'New album'), [item.businessName, item.unit].filter(Boolean).join(' · '));
        $('photo-back').hidden = false;
        $('photo-new').hidden = true;
        $('photo-business-wrap').hidden = true;
        editor.hidden = true;
        status.textContent = item.id ? t('กำลังโหลดรูป…', 'Loading photos…') : '';
        renderPhotos();
        try {
            const loaded = item.id ? await store().loadPhotos(item) : [];
            if (current !== generation) return;
            photos = loaded;
            selected = new Set(loaded.map(photo => photo.id));
            status.textContent = '';
            if (managing) showEditor();
            else renderPhotos();
        } catch {
            if (current === generation) status.textContent = t('โหลดรูปไม่สำเร็จ กรุณากลับไปเลือกชุดใหม่', 'Could not load photos. Return to the album list and retry.');
        }
    }

    async function listAlbums() {
        const current = ++generation;
        const entry = business(managing ? picker.value : currentBusiness());
        album = null;
        photos = [];
        selected = new Set();
        editor.hidden = true;
        gallery.replaceChildren();
        $('photo-back').hidden = true;
        $('photo-new').hidden = !managing || !entry;
        $('photo-business-wrap').hidden = !managing;
        showTitle(managing ? t('จัดการชุดรูป', 'Manage albums') : t('ชุดรูปที่พัก', 'Property photo albums'),
            entry ? businessName(entry) : '');
        renderPhotos();
        if (!entry) {
            status.textContent = t('เลือกธุรกิจก่อนเปิดชุดรูป', 'Select a business first.');
            return;
        }
        if (!canRead() || !store()) {
            status.textContent = t('เข้าสู่ระบบ Google ด้วยบัญชีทีมจากเมนูจัดการก่อนเปิดชุดรูป', 'Sign in with your team Google account from Manage to open albums.');
            return;
        }
        status.textContent = t('กำลังโหลดชุดรูป…', 'Loading albums…');
        try {
            const items = await store().list(entry.id);
            if (current !== generation) return;
            status.textContent = items.length ? '' : t('ยังไม่มีชุดรูปสำหรับธุรกิจนี้', 'No albums for this business yet.');
            gallery.replaceChildren(...items.map(item => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'reply-control btn-outline';
                button.textContent = [item.title, item.unit, item.photoIds.length + t(' รูป', ' photos')].filter(Boolean).join(' · ');
                button.addEventListener('click', () => openAlbum(item));
                return button;
            }));
        } catch {
            if (current === generation) status.textContent = t('โหลดชุดรูปไม่สำเร็จ', 'Could not load albums.');
        }
    }

    function openDialog(edit) {
        if (edit && !canManage()) return;
        managing = edit;
        label();
        picker.replaceChildren(...businesses().map(entry => new Option(businessName(entry), entry.id)));
        if (business(currentBusiness())) picker.value = currentBusiness();
        if (!dialog.open) dialog.showModal();
        listAlbums();
    }

    $('open-photos').addEventListener('click', () => openDialog(false));
    $('manage-photos').addEventListener('click', () => {
        $('management-menu').open = false;
        openDialog(true);
    });
    picker.addEventListener('change', listAlbums);
    $('photo-close').addEventListener('click', () => { if (!writing) dialog.close(); });
    $('photo-back').addEventListener('click', () => { if (!writing) listAlbums(); });
    dialog.addEventListener('cancel', event => { if (writing) event.preventDefault(); });
    dialog.addEventListener('close', () => {
        generation++;
        album = null;
        photos = [];
        selected = new Set();
        renderPhotos();
    });
    $('photo-new').addEventListener('click', () => {
        const entry = business(picker.value);
        if (entry) openAlbum({ businessId: entry.id, businessName: businessName(entry), title: '', unit: '', published: false });
    });

    filesInput.addEventListener('change', async () => {
        const chosen = [...filesInput.files];
        filesInput.value = '';
        if (!chosen.length || !album || writing) return;
        if (photos.length + chosen.length > MAX_ALBUM_PHOTOS) {
            status.textContent = t('หนึ่งชุดใส่ได้สูงสุด ', 'Maximum photos per album: ') + MAX_ALBUM_PHOTOS;
            return;
        }
        const current = generation;
        writing = true;
        status.textContent = t('กำลังเตรียมรูป…', 'Preparing photos…');
        renderPhotos();
        try {
            const added = [];
            for (const file of chosen) added.push(await preparePhoto(file));
            if (current !== generation) return;
            photos.push(...added);
            status.textContent = photos.length + t(' รูปพร้อมบันทึก', ' photos ready to save');
        } catch {
            if (current === generation) status.textContent = t('เปิดรูปบางไฟล์ไม่ได้ กรุณาลองรูป JPG หรือ PNG', 'Could not open one of the files. Try JPG or PNG.');
        } finally {
            writing = false;
            if (dialog.open) renderPhotos();
        }
    });

    editor.addEventListener('submit', async event => {
        event.preventDefault();
        if (writing || !album || !canManage()) return;
        const title = name.value.trim();
        if (!title || !photos.length) {
            status.textContent = t('กรอกชื่อชุดและเลือกรูปอย่างน้อยหนึ่งรูป', 'Enter an album name and add at least one photo.');
            return;
        }
        writing = true;
        const current = generation;
        status.textContent = t('กำลังบันทึกชุดรูป…', 'Saving album…');
        renderPhotos();
        try {
            const unitName = unit.value ? unit.selectedOptions[0].textContent : '';
            await store().save({ ...album, title, unit: unitName, published: makePublic.checked }, photos);
            if (current !== generation) return;
            await listAlbums();
            say(t('บันทึกชุดรูปแล้ว', 'Album saved.'));
        } catch {
            if (current === generation) status.textContent = t('บันทึกไม่สำเร็จ กรุณาตรวจรูปและลองอีกครั้ง', 'Could not save the album. Check the files and retry.');
        } finally {
            writing = false;
            if (dialog.open) renderPhotos();
        }
    });

    share.addEventListener('click', async () => {
        const chosen = photos.filter(item => selected.has(item.id)).map(item => item.file);
        if (share.disabled || !chosen.length) return;
        if (!canSharePhotos(chosen)) {
            status.textContent = t('เครื่องนี้แชร์ไฟล์รูปไม่ได้ ใช้ปุ่มดาวน์โหลดรูปได้', 'File sharing is unavailable. Download the photos instead.');
            return;
        }
        share.disabled = true;
        try {
            await sharePhotos(chosen);
        } catch (error) {
            if (error?.name !== 'AbortError') status.textContent = t('เปิดเมนูแชร์ไม่สำเร็จ ลองใหม่หรือดาวน์โหลดรูป', 'Could not share. Retry or download the photos.');
        } finally { share.disabled = false; }
    });

    copyLink.addEventListener('click', () => {
        if (album?.published) copy(albumLink(album.id), copyLink);
    });
    download.addEventListener('click', async () => {
        const chosen = photos.filter(item => selected.has(item.id));
        if (!chosen.length || download.disabled || !album) return;
        const title = album.title;
        download.disabled = true;
        try {
            const { zipSync } = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');
            const entries = await Promise.all(chosen.map(async ({ file }, index) =>
                ['photo-' + String(index + 1).padStart(2, '0') + '.jpg', new Uint8Array(await file.arrayBuffer())]));
            const archive = zipSync(Object.fromEntries(entries), { level: 0 });
            const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = title.replace(/[<>:"/\\|?*]/g, '-') + '.zip';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
            status.textContent = t('สร้าง ZIP ไม่สำเร็จ สามารถดาวน์โหลดจากใต้รูปทีละใบได้', 'Could not create the ZIP. Download photos individually below each image.');
        } finally { download.disabled = false; }
    });
}
