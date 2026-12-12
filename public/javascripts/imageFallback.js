(function () {
    document.addEventListener(
        'error',
        function (event) {
            const target = event.target;
            if (!target || target.tagName !== 'IMG') return;

            const fallbackSrc = target.getAttribute('data-fallback-src');
            if (!fallbackSrc || target.dataset.fallbackApplied === 'true') return;

            target.dataset.fallbackApplied = 'true';
            target.removeAttribute('crossorigin');
            target.src = fallbackSrc;
        },
        true
    );
})();
