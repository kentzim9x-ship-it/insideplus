function resolveAssetUrl(rawUrl, fallbackUrl = '') {
    let url = String(rawUrl || '').replace(/^\[|\]$/g, '').replace(/^["']|["']$/g, '').trim();
    if (!url) return fallbackUrl;

    // Giữ nguyên nếu là URL ảnh bên ngoài (Cloudinary, Unsplash, data URI...)
    if (/^(https?:\/\/|data:)/i.test(url)) return url;

    // Trang chủ (index.html) nằm ở thư mục gốc nên prefix là './', nếu ở thư mục con thì là '../'
    const isSubFolder = /\/(INSIDE|SOCK|TSHIRT|PRODUCT|CHECKOUT)\//i.test(window.location.pathname);
    const prefix = isSubFolder ? '../' : './';

    return prefix + url.replace(/^(\.\/|\.\.\/)+/, '');
}

function getCategoryPageUrl(category) {
    const cat = (category || 'inside').toLowerCase();
    if (cat === 'sock') return 'SOCK/sock.html';
    if (cat === 'tshirt') return 'TSHIRT/tshirt.html';
    return 'INSIDE/inside.html';
}

let lastScrollTop = 0;
let scrollTimeout = null;

/* 1. XỬ LÝ BÔI ĐẬM LOGO INSIDE+ */
function handleLogoClick(element) {
    clearAllBoldActiveStates();
    const logoEl = element || document.getElementById('btn-logo-main');
    if (logoEl) logoEl.classList.add('btn-bold-active');
}

/* 2. XỬ LÝ BÔI ĐẬM NÚT TÌM KIẾM */
function handleSearchBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    openSearchModal();
}

/* 3. XỬ LÝ BÔI ĐẬM NÚT MENU ☰ */
function handleMenuBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

/* 4. XỬ LÝ BÔI ĐẬM CÁC NÚT X ĐÓNG */
function handleCloseDrawerBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

function handleCloseSearchBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    closeSearchModal();
}

/* 5. XỬ LÝ BÔI ĐẬM MỤC BÊN TRONG MENU ☰ */
function handleDrawerNavItemClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

/* 6. XỬ LÝ MENU DƯỚI CÙNG MOBILE */
function handleBottomNavItemClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('active-bold');
}

/* XÓA TẤT CẢ TRẠNG THÁI ACTIVE TRƯỚC ĐÓ VÀ KHI QUAY LẠI TRANG (BACK BUTTON) */
function clearAllBoldActiveStates() {
    document.querySelectorAll('.btn-bold-active, .active-bold').forEach(el => {
        el.classList.remove('btn-bold-active', 'active-bold');
    });
}

// Lắng nghe sự kiện quay lại trang từ cache (PAGELOAD / BACK BUTTON) để xóa trạng thái bôi đậm cũ
window.addEventListener('pageshow', () => {
    clearAllBoldActiveStates();
});

/* XỬ LÝ ĐỔI MÀU HEADER VÀ ẨN/HIỆN BOTTOM MENU KHI SCROLL */
window.addEventListener('scroll', () => {
    const header = document.getElementById('main-header');
    const bottomNav = document.getElementById('mobile-bottom-nav');
    const currentScroll = window.pageYOffset || document.documentElement.scrollTop;

    // Đổi style Header
    if (currentScroll > 50) {
        header.classList.add('scrolled');
    } else {
        header.classList.remove('scrolled');
    }

    // Xử lý ẩn/hiện Bottom Nav trên Mobile
    if (bottomNav && window.innerWidth < 768) {
        if (currentScroll < lastScrollTop) {
            bottomNav.classList.add('nav-hidden');
        } else if (currentScroll > lastScrollTop) {
            bottomNav.classList.remove('nav-hidden');
        }

        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
            bottomNav.classList.remove('nav-hidden');
        }, 150);
    }

    lastScrollTop = currentScroll <= 0 ? 0 : currentScroll;
});

/* BẬT TẮT MOBILE NAV DRAWER TOÀN MÀN HÌNH (#363636 NỀN TRONG SUỐT) */
function toggleMobileNavDrawer() {
    const drawer = document.getElementById('mobile-nav-drawer');
    const panel = document.getElementById('mobile-nav-panel');
    if (!drawer || !panel) return;

    if (drawer.classList.contains('hidden')) {
        drawer.classList.remove('hidden');
        document.body.classList.add('drawer-open');
        if (window.lucide) lucide.createIcons({ root: drawer });
        setTimeout(() => {
            panel.classList.remove('-translate-x-full');
        }, 10);
    } else {
        panel.classList.add('-translate-x-full');
        document.body.classList.remove('drawer-open');
        setTimeout(() => {
            drawer.classList.add('hidden');
            clearAllBoldActiveStates();
        }, 300);
    }
}

let savedScrollPositionY = 0;

function openSearchModal() {
    const searchModal = document.getElementById('search-modal');
    if (!searchModal) return;

    savedScrollPositionY = window.scrollY;

    // Reset các trạng thái animation đóng cũ
    searchModal.classList.remove('is-closing', 'hidden');
    searchModal.scrollTop = 0;

    document.body.classList.add('drawer-open');
    document.body.style.top = `-${savedScrollPositionY}px`;

    const input = document.getElementById('search-input');
    if (input) {
        input.value = '';
        handleSearchInput('');
        // Tự động focus vào ô tìm kiếm sau khi hiệu ứng hoàn tất
        setTimeout(() => input.focus(), 250);
    }

    if (window.lucide) lucide.createIcons({ root: searchModal });
}

function closeSearchModal() {
    const searchModal = document.getElementById('search-modal');
    if (!searchModal || searchModal.classList.contains('hidden')) return;

    // Kích hoạt animation trượt ngược lên trên
    searchModal.classList.add('is-closing');

    // Chờ animation kéo lên hoàn tất (300ms) rồi mới ẩn modal
    setTimeout(() => {
        searchModal.classList.add('hidden');
        searchModal.classList.remove('is-closing');

        document.body.classList.remove('drawer-open');
        document.body.style.top = '';
        window.scrollTo(0, savedScrollPositionY);

        clearAllBoldActiveStates();
    }, 280);
}

function fillSearch(keyword) {
    const input = document.getElementById('search-input');
    input.value = keyword;
    handleSearchInput(keyword);
}

function clearViewedProducts() {
    localStorage.removeItem('viewed_products');
    renderViewedProducts();
}

async function handleSearchInput(query) {
    const titleEl = document.getElementById('search-results-title');
    const resultsHeader = document.getElementById('search-results-header');
    const clearInputBtn = document.getElementById('btn-clear-search-input');
    const container = document.getElementById('viewed-products-container');
    if (!container) return;

    const hasQuery = query && query.trim().length > 0;
    if (clearInputBtn) clearInputBtn.classList.toggle('hidden', !hasQuery);

    if (!hasQuery) {
        if (resultsHeader) resultsHeader.classList.add('hidden');
        renderViewedProducts();
        return;
    }

    if (resultsHeader) resultsHeader.classList.remove('hidden');
    if (titleEl) titleEl.innerText = `Kết quả tìm kiếm cho "${query.trim()}"`;

    // Nạp toàn bộ sản phẩm từ cache/JSON nếu chưa có
    let allProducts = [];
    if (typeof ensureAllProductsLoaded === 'function') {
        const productsMap = await ensureAllProductsLoaded();
        allProducts = Object.values(productsMap);
    } else if (typeof originalProducts !== 'undefined') {
        allProducts = originalProducts;
    }

    const q = query.toLowerCase().trim();
    const matches = allProducts.filter(p =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.id && p.id.toLowerCase().includes(q))
    );

    if (matches.length === 0) {
        container.innerHTML = '<p class="col-span-full text-center text-sm sm:text-base text-slate-400 font-bold uppercase tracking-wider py-8">Không tìm thấy sản phẩm nào.</p>';
        return;
    }

    container.innerHTML = matches.map(p => {
        const rawImg = (p.colors && p.colors[0] && p.colors[0].images && p.colors[0].images[0]) || '';
        const img = resolveAssetUrl(rawImg);
        const cat = p.category || 'inside';
        return `
            <div class="group cursor-pointer" onclick="navigateToProduct('${p.id}', '${cat}', 0)">
                <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden border border-slate-100">
                    <img src="${img}" loading="lazy" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105">
                    <span class="font-tech absolute top-2 left-2 bg-white/90 backdrop-blur-sm text-[9px] font-black uppercase tracking-widest text-slate-900 px-2 py-0.5">${cat}</span>
                </div>
                <h4 class="font-medium text-slate-900 text-xs sm:text-sm mt-2 line-clamp-1">${p.name}</h4>
                <p class="price text-xs sm:text-sm font-semibold text-slate-700">${Number(p.price || 0).toLocaleString('vi-VN')}đ</p>
            </div>
        `;
    }).join('');
    if (window.lucide) lucide.createIcons({ root: container });
}

function navigateToProduct(productId, category, colorIdx = 0) {
    const cleanCat = String(category || '').trim().toLowerCase();
    const formattedProduct = formatProductCode(productId, cleanCat);
    const formattedColor = formatColorCode(colorIdx, cleanCat);

    window.location.href = `PRODUCT/product.html?product=${encodeURIComponent(formattedProduct)}&color=${encodeURIComponent(formattedColor)}`;
}

function formatProductCode(productId, category) {
    return String(productId || '').toUpperCase();
}

function getColorPrefix(category) {
    const cleanCat = String(category || '').trim().toLowerCase();
    if (cleanCat === 'sock') return 'CS';
    if (cleanCat === 'tshirt') return 'CT';
    return 'CI';
}

function formatColorCode(colorIdx, category) {
    const prefix = getColorPrefix(category);
    const num = (typeof colorIdx === 'number' ? colorIdx : 0) + 1;
    return prefix + String(num).padStart(2, '0');
}

function renderViewedProducts() {
    const viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    const container = document.getElementById('viewed-products-container');
    if (!container) return;

    if (viewed.length === 0) {
        container.innerHTML = '<p class="col-span-full text-center text-sm sm:text-base text-slate-400 font-bold uppercase tracking-wider py-8"></p>';
        return;
    }

    container.innerHTML = viewed.map(p => {
        const cIdx = p.currentColorIdx || 0;
        const prodCode = formatProductCode(p.id, p.category);
        const colorCode = formatColorCode(cIdx, p.category);
        const rawImg1 = (p.images && p.images[0]) || '';
        const img1 = resolveAssetUrl(rawImg1);

        // Xác định prefix để gọi đúng product.html từ bất kỳ cấp thư mục nào
        const isInSubFolder = window.location.pathname.includes('/PRODUCT/') || window.location.pathname.includes('/product/');
        const prefix = isInSubFolder ? '' : 'PRODUCT/';

        return `<div class="group cursor-pointer" onclick="window.location.href='${prefix}product.html?product=${encodeURIComponent(prodCode)}&color=${encodeURIComponent(colorCode)}'">
            <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden border border-slate-100">
                <img src="${img1}" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105">
                <span class="font-tech absolute top-2 left-2 bg-white/90 text-[9px] font-black uppercase text-slate-900 px-2 py-0.5">${p.category || ''}</span>
            </div>
        </div>`;
    }).join('');
    if (window.lucide) lucide.createIcons({ root: container });
}

function toggleChatMenu() {
    const group = document.getElementById('social-links-group');
    const icon = document.getElementById('chat-icon');
    group.classList.toggle('hidden');
    if (!group.classList.contains('hidden')) {
        icon.setAttribute('data-lucide', 'x');
    } else {
        icon.setAttribute('data-lucide', 'message-circle');
    }
    if (window.lucide) lucide.createIcons();
}

function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* LẤY DỮ LIỆU ƯU ĐÃI TỪ FILE data/offers.json VÀ HIỂN THỊ MARQUEE */
async function initPromoMarquee() {
    const bar = document.getElementById('promo-marquee-bar');
    const track = document.getElementById('promo-marquee-track');
    if (!bar || !track) return;

    // Xác định đường dẫn tương đối tới data/offers.json dù đang ở trang chủ hay thư mục con (INSIDE/, SOCK/, PRODUCT/,...)
    const isSubFolder = /\/(INSIDE|SOCK|TSHIRT|PRODUCT|CHECKOUT)\//i.test(window.location.pathname);
    const jsonUrl = isSubFolder ? '../data/offers.json' : 'data/offers.json';

    try {
        const res = await fetch(`${jsonUrl}?v=${Date.now()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const rawData = await res.json();
        // Hỗ trợ cả cấu trúc mảng trực tiếp [...] hoặc object bọc ngoài { offers: [...] } / { data: [...] }
        const list = Array.isArray(rawData)
            ? rawData
            : (rawData.offers || rawData.data || []);

        const activeOffers = list
            .filter(item => {
                if (!item || !item.name) return false;
                const val = item.show_yn;
                return val === true || String(val).trim().toUpperCase() === 'TRUE';
            })
            .map(item => String(item.name).trim());

        // Nếu không có Offer nào show_yn = true -> Ẩn thanh đen & đưa Header về sát mép trên
        if (activeOffers.length === 0) {
            bar.classList.add('hidden');
            document.body.classList.remove('has-promo-bar');
            return;
        }

        // Render các offer ngăn cách bởi dấu chấm tròn •
        const singleGroupHtml = activeOffers
            .map(offer => `<span class="marquee-item text-sm"><span>${offer}</span><span class="marquee-dot text-xl">•</span></span>`)
            .join('');

        // Nhân đôi cụm nội dung để chạy vòng lặp vô tận mượt mà
        const repeatCount = Math.max(4, Math.ceil(12 / activeOffers.length));
        const halfContent = singleGroupHtml.repeat(repeatCount);
        track.innerHTML = halfContent + halfContent;

        // Tự động căn tốc độ chạy theo tổng độ dài chữ
        const totalChars = activeOffers.join('').length * repeatCount;
        const duration = Math.max(20, Math.round(totalChars * 0.18));
        track.style.animationDuration = `${duration}s`;

        bar.classList.remove('hidden');
        document.body.classList.add('has-promo-bar');

    } catch (err) {
        console.warn('Không tải được data/offers.json:', err.message);
        bar.classList.add('hidden');
        document.body.classList.remove('has-promo-bar');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initPromoMarquee();
    if (window.lucide) lucide.createIcons();
    updateCartBadge();
    if (sessionStorage.getItem('auto_open_cart') === 'true') {
        sessionStorage.removeItem('auto_open_cart');
        openCartModal();
    }
});

// CẬP NHẬT LẮNG NGHE SỰ KIỆN ESC VÀ VUỐT MOBILE
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
        const quickAddModal = document.getElementById('quick-add-cart-modal');
        if (quickAddModal && !quickAddModal.classList.contains('hidden')) {
            if (typeof closeQuickAddToCartModal === 'function') closeQuickAddToCartModal();
            return;
        }

        const quickEditDrawer = document.getElementById('quick-edit-drawer');
        if (quickEditDrawer && !quickEditDrawer.classList.contains('hidden')) {
            if (typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer();
            return;
        }

        const voucherDrawer = document.getElementById('voucher-drawer');
        if (voucherDrawer && !voucherDrawer.classList.contains('hidden')) {
            if (typeof closeVoucherDrawer === 'function') closeVoucherDrawer();
            return;
        }

        const cartModal = document.getElementById('cart-modal');
        if (cartModal && !cartModal.classList.contains('hidden')) {
            if (typeof closeCartModal === 'function') closeCartModal();
            return;
        }

        const infoDrawer = document.getElementById('info-drawer');
        if (infoDrawer && !infoDrawer.classList.contains('hidden')) {
            closeInfoDrawer();
            return;
        }

        const introDrawer = document.getElementById('intro-drawer');
        if (introDrawer && !introDrawer.classList.contains('hidden')) {
            closeIntroDrawer();
            return;
        }

        const sizeModal = document.getElementById('size-modal');
        if (sizeModal && !sizeModal.classList.contains('hidden')) {
            closeSizeModal();
            return;
        }

        const searchModal = document.getElementById('search-modal');
        if (searchModal && !searchModal.classList.contains('hidden')) {
            closeSearchModal();
            return;
        }

        const filterDrawer = document.getElementById('filter-drawer');
        if (filterDrawer && !filterDrawer.classList.contains('hidden')) {
            closeFilterDrawer();
            return;
        }

        const mobileNav = document.getElementById('mobile-nav-drawer');
        if (mobileNav && !mobileNav.classList.contains('hidden')) {
            toggleMobileNavDrawer();
            clearAllBoldActiveStates();
            return;
        }

        const productDrawer = document.getElementById('product-drawer');
        if (productDrawer && !productDrawer.classList.contains('hidden')) {
            closeProductDrawer(true);
            return;
        }
    }
});

let touchStartX = 0;
let touchStartY = 0;
document.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
}, { passive: true });

document.addEventListener('touchend', function (e) {
    // Bỏ qua nếu người dùng vuốt từ mép trái màn hình (< 30px) để Back trang, tránh lag transition
    if (touchStartX < 30) return;

    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;

    const deltaX = touchEndX - touchStartX;
    const deltaY = Math.abs(touchEndY - touchStartY);

    // Xử lý vuốt mở/đóng Navigation Mobile
    const mobileNav = document.getElementById('mobile-nav-drawer');
    if (mobileNav && !mobileNav.classList.contains('hidden')) {
        if (deltaX < -50 && Math.abs(deltaX) > deltaY) {
            toggleMobileNavDrawer();
            clearAllBoldActiveStates();
            return;
        }
    }

    // Tối ưu các Drawer phụ khi Swipe Right
    if (deltaX > 60 && deltaX > deltaY) {
        const drawers = ['quick-edit-drawer', 'voucher-drawer', 'cart-modal', 'info-drawer', 'intro-drawer', 'search-modal'];
        for (let id of drawers) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                if (id === 'quick-edit-drawer' && typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer();
                if (id === 'voucher-drawer' && typeof closeVoucherDrawer === 'function') closeVoucherDrawer();
                if (id === 'cart-modal' && typeof closeCartModal === 'function') closeCartModal();
                if (id === 'info-drawer') closeInfoDrawer();
                if (id === 'intro-drawer') closeIntroDrawer();
                if (id === 'search-modal') closeSearchModal();
                return;
            }
        }
    }
}, { passive: true });