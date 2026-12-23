(() => {
  // Yield cleanly when the unified Canva Invitation Studio is active (Uploads & Audio are integrated in its left rail).
  if (window.__CANVA_STUDIO_ACTIVE__ || window.CanvaInvitationStudio) return;
  const params = new URLSearchParams(location.search);
  const clientId = Number(params.get('clientId')) || null;
  const isEditor = params.get('edit') === '1';
  if (!isEditor || !clientId) return;

  const isLocalHost = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
  const apiUrl = `${isLocalHost ? `${location.protocol === 'file:' ? 'http:' : location.protocol}//${location.hostname || 'localhost'}:4000` : location.origin}/api`;
  const token = () => localStorage.getItem('admin_dashboard_token');
  let uploads = [];
  let selectedImage = null;
  let backsoundUploadId = null;
  let backsoundUrl = null;

  async function request(path, options = {}) {
    const response = await fetch(`${apiUrl}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}`, ...(options.headers || {}) }
    });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Permintaan aset workspace gagal.');
    return data;
  }

  async function download(uploadId) {
    const response = await fetch(`${apiUrl}/workspace-uploads/${uploadId}/download`, { headers: { Authorization: `Bearer ${token()}` } });
    if (!response.ok) throw new Error('File tidak dapat dimuat dari Workspace Upload.');
    return response.blob();
  }

  function fileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('File tidak dapat dibaca.'));
      reader.readAsDataURL(file);
    });
  }

  function blobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
      reader.readAsDataURL(blob);
    });
  }

  function status(message, error = false) {
    const target = document.querySelector('#workspace-asset-status');
    target.textContent = message;
    target.classList.toggle('is-error', error);
  }

  function render() {
    const imageList = document.querySelector('#workspace-image-library');
    const musicList = document.querySelector('#workspace-music-library');
    const images = uploads.filter((item) => item.file_type === 'image');
    const music = uploads.filter((item) => item.file_type === 'music');
    imageList.innerHTML = images.length ? images.map((item) => `<button type="button" data-workspace-image="${item.id}">${escape(item.original_name)}</button>`).join('') : '<span>Belum ada gambar.</span>';
    musicList.innerHTML = music.length ? music.map((item) => `<button type="button" data-workspace-music="${item.id}" class="${Number(item.id) === backsoundUploadId ? 'active' : ''}">${escape(item.original_name)}</button>`).join('') : '<span>Belum ada musik.</span>';
  }

  function escape(value) {
    return String(value || '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
  }

  async function refresh() {
    const result = await request(`/workspace-uploads?clientId=${clientId}`);
    uploads = result.uploads || [];
    render();
  }

  async function compressImageBlob(file) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      const objUrl = URL.createObjectURL(file);
      el.onload = () => { URL.revokeObjectURL(objUrl); resolve(el); };
      el.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('File gambar tidak dapat dibaca.')); };
      el.src = objUrl;
    });
    const scale = Math.min(1, 1400 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const toBlob = (mime, q) => new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), mime, q));
    let blob = await toBlob('image/webp', 0.8);
    let mimeType = 'image/webp';
    if (!blob || blob.type !== 'image/webp') {
      mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      blob = await toBlob(mimeType, 0.8);
    }
    if (!blob) throw new Error('Gambar tidak dapat dikompresi.');
    const ext = mimeType === 'image/webp' ? '.webp' : mimeType === 'image/png' ? '.png' : '.jpg';
    const originalName = `${String(file.name || 'photo').replace(/\.[^.]+$/, '')}${ext}`;
    return { blob, mimeType, originalName };
  }

  async function upload(fileType, file) {
    if (!file) throw new Error('Pilih file terlebih dahulu.');
    const isImage = fileType === 'image';
    if (isImage ? !file.type.startsWith('image/') : !file.type.startsWith('audio/')) throw new Error(`Pilih file ${isImage ? 'gambar' : 'musik'} yang valid.`);
    let targetBlob = file;
    let originalName = file.name;
    let mimeType = file.type;
    if (isImage) {
      const compressed = await compressImageBlob(file);
      targetBlob = compressed.blob;
      originalName = compressed.originalName;
      mimeType = compressed.mimeType;
    }
    if (targetBlob.size > 3 * 1024 * 1024) throw new Error('Ukuran file maksimum adalah 3 MB.');
    const contentBase64 = await fileAsBase64(targetBlob);
    const result = await request('/workspace-uploads', {
      method: 'POST',
      body: JSON.stringify({ clientId, fileType, originalName, mimeType, contentBase64 })
    });
    await refresh();
    return result.upload;
  }

  async function applyImage(uploadId) {
    if (!selectedImage) throw new Error('Klik foto pada kanvas terlebih dahulu, lalu pilih gambar dari library.');
    const image = await download(uploadId);
    selectedImage.src = await blobAsDataUrl(image);
    status('Foto diterapkan. Klik Simpan pada editor untuk menyimpan desain.');
  }

  async function prepareBacksound(uploadId, shouldPlay = true) {
    const audioBlob = await download(uploadId);
    if (backsoundUrl) URL.revokeObjectURL(backsoundUrl);
    backsoundUrl = URL.createObjectURL(audioBlob);
    let audio = document.querySelector('#workspace-backsound-preview');
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'workspace-backsound-preview';
      audio.loop = true;
      document.body.append(audio);
    }
    audio.src = backsoundUrl;
    backsoundUploadId = Number(uploadId);
    render();
    if (shouldPlay) await audio.play().catch(() => {});
  }

  async function setBacksound(uploadId, shouldPlay = true) {
    await request(`/client-workspace/${clientId}/assets`, { method: 'PUT', body: JSON.stringify({ backsoundUploadId: uploadId }) });
    await prepareBacksound(uploadId, shouldPlay);
    status('Backsound workspace diperbarui dan tersimpan.');
  }

  function installPanel() {
    document.head.insertAdjacentHTML('beforeend', '<style>.workspace-asset-panel{position:fixed;z-index:999999;right:18px;bottom:18px;width:min(360px,calc(100vw - 36px));max-height:72vh;overflow:auto;padding:16px;border-radius:14px;background:#111827;color:#fff;box-shadow:0 18px 45px rgba(0,0,0,.24);font:13px/1.45 Arial,sans-serif}.workspace-asset-panel h2{margin:0 0 4px;font-size:16px}.workspace-asset-panel p{margin:0 0 12px;color:#c7d0dc}.workspace-asset-panel h3{margin:15px 0 7px;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#e6ff66}.workspace-asset-panel input{width:100%;margin:5px 0 8px;color:#dbe3ee}.workspace-asset-panel button{margin:3px 4px 3px 0;padding:7px 9px;border:0;border-radius:7px;background:#273142;color:#fff;cursor:pointer}.workspace-asset-panel button:hover,.workspace-asset-panel button.active{background:#e6ff66;color:#111827}.workspace-asset-library{display:flex;flex-wrap:wrap;gap:3px}.workspace-asset-library span{color:#aeb7c6}.workspace-asset-status{margin-top:13px!important;font-size:12px}.workspace-asset-status.is-error{color:#fca5a5}</style>');
    document.body.insertAdjacentHTML('beforeend', '<aside class="workspace-asset-panel"><h2>Aset Workspace</h2><p>Klik foto di kanvas, lalu gunakan gambar dari library atau unggah gambar baru.</p><h3>Foto terpilih</h3><p id="workspace-selected-image">Belum ada foto dipilih.</p><input id="workspace-direct-image" type="file" accept="image/*" /><div id="workspace-image-library" class="workspace-asset-library"></div><h3>Backsound</h3><input id="workspace-direct-music" type="file" accept="audio/*" /><div id="workspace-music-library" class="workspace-asset-library"></div><button id="workspace-play-backsound" type="button">Putar backsound</button><p id="workspace-asset-status" class="workspace-asset-status"></p></aside>');
    document.querySelector('#workspace-direct-image').addEventListener('change', async (event) => {
      try { const uploaded = await upload('image', event.target.files?.[0]); await applyImage(uploaded.id); } catch (error) { status(error.message, true); } finally { event.target.value = ''; }
    });
    document.querySelector('#workspace-direct-music').addEventListener('change', async (event) => {
      try { const uploaded = await upload('music', event.target.files?.[0]); await setBacksound(uploaded.id); } catch (error) { status(error.message, true); } finally { event.target.value = ''; }
    });
    document.querySelector('#workspace-image-library').addEventListener('click', (event) => {
      const id = Number(event.target.dataset.workspaceImage);
      if (id) applyImage(id).catch((error) => status(error.message, true));
    });
    document.querySelector('#workspace-music-library').addEventListener('click', (event) => {
      const id = Number(event.target.dataset.workspaceMusic);
      if (id) setBacksound(id).catch((error) => status(error.message, true));
    });
    document.querySelector('#workspace-play-backsound').addEventListener('click', () => {
      const audio = document.querySelector('#workspace-backsound-preview');
      if (!audio) return status('Pilih backsound terlebih dahulu.', true);
      audio.paused ? audio.play() : audio.pause();
    });
    document.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.workspace-asset-panel')) return;
      const image = event.target.closest('img');
      if (!image) return;
      selectedImage = image;
      document.querySelector('#workspace-selected-image').textContent = `Foto dipilih: ${image.alt || 'gambar pada kanvas'}`;
    }, true);
  }

  async function initialize() {
    if (!token()) return;
    installPanel();
    try {
      await refresh();
      const result = await request(`/client-workspace/${clientId}/assets`);
      backsoundUploadId = Number(result.assets?.backsound_upload_id) || null;
      render();
      if (backsoundUploadId) {
        await prepareBacksound(backsoundUploadId, false);
        status('Backsound tersimpan. Tekan Putar backsound untuk pratinjau.');
      }
    } catch (error) { status(error.message, true); }
  }

  initialize();
})();
