/**
 * A4 Overflow Check
 *
 * Measures the rendered resume content inside the preview iframe and
 * shows a warning banner when content exceeds a single A4 page (297mm).
 *
 * Triggers:
 *   - iframe `load` event (initial + after live-reload cache-bust)
 *   - the iframe's webfonts finishing load (contentDocument.fonts.ready),
 *     since display=swap fonts change text metrics after `load`
 *   - window resize (debounced)
 *
 * No stacking: checkOverflow only acts on a state CHANGE (fit <-> over),
 * and the "over" branch synchronously sweeps any stale #a4Overflow nodes
 * (including ones mid fade-out) before re-showing, so at most one banner
 * ever exists. The iframe `load` handler resets the tracked state, so
 * every reload (and thus every live edit) is re-evaluated and the banner
 * measurement refreshed. Skipping unchanged states also avoids
 * re-animating the banner on each resize tick and respects a manual
 * dismissal until the next reload.
 */

(function () {
    'use strict';

    const BANNER_ID = 'a4Overflow';
    // 1mm = 3.7795275591px at 96 DPI (CSS reference pixel)
    const PX_PER_MM = 3.7795275591;
    // A4 height = 297mm
    const A4_HEIGHT_PX = 297 * PX_PER_MM;
    // Tolerance: ignore overflows within ~1mm (rounding / sub-pixel layout)
    const TOLERANCE_PX = 4;

    let resizeTimer = null;
    let checkTimer = null;
    let lastState = null; // 'over' | 'fit' | null (only act on changes)

    function getResumeFrame() {
        return document.getElementById('resumeFrame');
    }

    function sweepStaleBanners() {
        // Synchronous removal of any banner element (including those mid
        // fade-out from a previous hideBanner()) so we never stack.
        document.querySelectorAll('#' + BANNER_ID).forEach((el) => el.remove());
    }

    function measureContentHeight(frame) {
        try {
            const doc = frame.contentDocument;
            if (!doc) return null;
            // Prefer .page (v2 single-A4 container) or .container (legacy v1)
            const target = doc.querySelector('.page, .container') || doc.body;
            if (!target) return null;
            return Math.max(target.scrollHeight, target.getBoundingClientRect().height);
        } catch (e) {
            // Cross-origin or detached doc; silently skip
            return null;
        }
    }

    function checkOverflow() {
        const frame = getResumeFrame();
        if (!frame) return;
        const height = measureContentHeight(frame);
        if (height == null) return;

        const overflowPx = height - A4_HEIGHT_PX;
        if (overflowPx > TOLERANCE_PX) {
            if (lastState === 'over') return; // already warned; don't re-animate
            lastState = 'over';
            const overMm = (overflowPx / PX_PER_MM).toFixed(1);
            sweepStaleBanners();
            if (typeof showBanner === 'function') {
                showBanner(BANNER_ID, {
                    type: 'warning',
                    icon: 'fa-triangle-exclamation',
                    message: `Content exceeds one A4 page by ~${overMm} mm. Trim before exporting.`,
                    showClose: true
                });
            }
        } else {
            if (lastState === 'fit') return; // already within bounds
            lastState = 'fit';
            if (typeof hideBanner === 'function') {
                hideBanner(BANNER_ID);
            }
        }
    }

    function scheduleCheck(delay) {
        clearTimeout(checkTimer);
        checkTimer = setTimeout(checkOverflow, delay);
    }

    function attach() {
        const frame = getResumeFrame();
        if (!frame) return;
        frame.addEventListener('load', () => {
            // Reset state so every reload re-evaluates and refreshes the
            // measurement once fonts/layout have settled.
            lastState = null;
            // Fallback re-check in case FontFaceSet is unavailable or
            // fonts.ready is slow to resolve.
            scheduleCheck(600);
            // Preferred re-check: webfonts load asynchronously after `load`
            // and (with display=swap) change text metrics when they swap in,
            // so re-measure as soon as the iframe's fonts are ready rather
            // than reporting overflow against fallback-font metrics.
            try {
                const fonts = frame.contentDocument && frame.contentDocument.fonts;
                if (fonts && fonts.ready) {
                    fonts.ready.then(() => scheduleCheck(0)).catch(() => {});
                }
            } catch (e) {
                // Cross-origin or detached doc; rely on the timeout fallback.
            }
        });
    }

    function init() {
        attach();
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(checkOverflow, 200);
        });
        // Initial check in case iframe loaded before this script ran.
        scheduleCheck(500);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
