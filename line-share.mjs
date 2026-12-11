const LINE_SHARE_URL = 'https://line.me/R/share?';
const MAX_DIRECT_URL_LENGTH = 8000;

export function lineShareMode({ userAgent = '', userAgentData, maxTouchPoints = 0 }) {
    if (/Android/i.test(userAgent) || userAgentData?.platform === 'Android') return 'sheet';
    if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) {
        return 'link';
    }
    return userAgentData?.mobile ? 'sheet' : 'desktop';
}

// Older cached pages still import this function.
export function isLineMobile(device) {
    return lineShareMode(device) !== 'desktop';
}

export async function shareLineText(text, { privateDraft = false, preferShareSheet = false, openLine, nativeShare, copy }) {
    if (typeof text !== 'string' || !text.trim() || text.trim() === '...') return 'empty';

    if (!privateDraft && !preferShareSheet) {
        const query = new URLSearchParams({ text }).toString().replace(/\+/g, '%20');
        const url = LINE_SHARE_URL + query;
        if (url.length <= MAX_DIRECT_URL_LENGTH) {
            openLine(url);
            return 'line';
        }
    }

    if (nativeShare) {
        try {
            await nativeShare({ text });
            return 'native';
        } catch (error) {
            if (error?.name === 'AbortError') return 'cancelled';
            if (error?.name === 'InvalidStateError') return 'busy';
        }
    }
    return await copy(text) ? 'copied' : 'unavailable';
}
