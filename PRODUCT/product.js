let originalProducts = [];
let colorsDictionary = {}; // Lưu trữ bảng tra cứu màu: { "xam": { name: "Xám", hex: "#808080" } }
let currentProduct = null;
let currentSelectedSize = null;
let currentGalleryImages = [];
let currentGalleryIndex = 0;
let currentQuantity = 1;

document.addEventListener('DOMContentLoaded', () => {
    initPromoMarquee();
    lucide.createIcons();
    loadHighlightVoucher();
    loadProductsData();
});

// Tải bảng tra cứu màu từ file JSON tĩnh (ưu tiên) hoặc Google Sheet COLORS
function loadColorsDictionary() {
    const colorsJsonUrl = '../data/colors.json';
    const colorsApiUrl = 'https://script.google.com/macros/s/AKfycbxECsm7sqwkmmxcyt1Arw553FCOvjBaj8oqJxL-k6DLMUjklgyG736xCcV8SwRQd3nw/exec?sheet=COLORS';

    const buildMap = (data) => {
        const map = {};
        if (Array.isArray(data)) {
            data.forEach(row => {
                const id = String(row.id || row.ID || '').trim().toLowerCase();
                if (id) {
                    map[id] = {
                        name: String(row.name || row.NAME || 'Màu sắc').trim(),
                        hex: String(row.hex || row.HEX || '#cccccc').trim()
                    };
                }
            });
        }
        return map;
    };

    return fetch(colorsJsonUrl)
        .then(res => {
            if (!res.ok) throw new Error('Không tìm thấy colors.json, chuyển sang gọi API sheet COLORS');
            return res.json();
        })
        .then(data => {
            colorsDictionary = buildMap(data);
            return colorsDictionary;
        })
        .catch(() => {
            return fetch(colorsApiUrl)
                .then(res => res.json())
                .then(data => {
                    colorsDictionary = buildMap(data);
                    return colorsDictionary;
                })
                .catch(err => {
                    console.error('Lỗi tải bảng màu COLORS:', err);
                    return {};
                });
        });
}

function loadProductsData() {
    const urlParams = new URLSearchParams(window.location.search);
    const colorParam = urlParams.get('color') || '';

    let jsonUrl = '../data/products_inside.json';
    if (colorParam.startsWith('CS')) jsonUrl = '../data/products_sock.json';
    else if (colorParam.startsWith('CT')) jsonUrl = '../data/products_tshirt.json';

    // Tải song song bảng màu COLORS và file sản phẩm trước khi xử lý dữ liệu
    Promise.all([
        loadColorsDictionary(),
        fetch(jsonUrl).then(res => {
            if (!res.ok) throw new Error('Không thể tải dữ liệu sản phẩm');
            return res.json();
        })
    ])
        .then(([_, data]) => {
            originalProducts = processRawProductsData(data);
            initProductPage();
            // KÍCH HOẠT LẠI BADGE GIỎ HÀNG VÀ VOUCHER TỪ CONFIG.JS
            if (typeof updateCartBadge === 'function') updateCartBadge();
        })
        .catch(err => {
            console.error("Lỗi tải dữ liệu sản phẩm:", err);
            document.getElementById('product-content-body').innerHTML = `<h3 class="text-center w-full col-span-full py-20 text-slate-500">Lỗi kết nối dữ liệu. Vui lòng tải lại trang.</h3>`;
        });
}

function processRawProductsData(data) {
    return (Array.isArray(data) ? data : []).map((item, index) => {
        let colors = [];
        try { colors = JSON.parse(item.colorsJSON || item.colors || "[]"); } catch (e) { if (Array.isArray(item.colors)) colors = item.colors; }

        colors = colors.map(c => {
            const colorId = String(c.id || '').trim().toLowerCase();
            const mappedColor = colorsDictionary[colorId] || {};

            return {
                ...c,
                id: colorId,
                name: mappedColor.name || c.name || 'Màu sắc',
                hex: mappedColor.hex || c.hex || '#cccccc',
                images: (c.images || []).map(img => String(img).replace(/^["']|["']$/g, '').trim())
            };
        });

        let introImages = [];
        try { introImages = JSON.parse(item.introImages || "[]").map(img => String(img).replace(/^["']|["']$/g, '').trim()); } catch (e) { if (Array.isArray(item.introImages)) introImages = item.introImages; }

        let usageGuideText = [];
        try { usageGuideText = JSON.parse(item.usageGuideText || "[]"); } catch (e) { if (Array.isArray(item.usageGuideText)) usageGuideText = item.usageGuideText; }

        const rawPrice = item.price ?? item.PRICE ?? 0;
        const rawOrigPrice = item.originalPrice ?? item.originalprice ?? item.ORIGINALPRICE ?? item.original_price ?? 0;

        const cleanPrice = Number(String(rawPrice).replace(/[^0-9]/g, '')) || 0;
        const cleanOrigPrice = Number(String(rawOrigPrice).replace(/[^0-9]/g, '')) || 0;
        const rawId = item.id || item.ID || item.productId || `SP_${index}`;

        return { ...item, id: String(rawId).trim(), price: cleanPrice, originalPrice: cleanOrigPrice, colors: colors, introImages: introImages, usageGuideText: usageGuideText };
    });
}

let highlightVoucherObj = null;

function loadHighlightVoucher() {
    const jsonUrl = '../data/vouchers.json';
    const sheetUrl = 'https://script.google.com/macros/s/AKfycbxECsm7sqwkmmxcyt1Arw553FCOvjBaj8oqJxL-k6DLMUjklgyG736xCcV8SwRQd3nw/exec?sheet=VOUCHERS';

    return fetch(jsonUrl)
        .then(res => {
            if (!res.ok) throw new Error('Không tải được file JSON tĩnh');
            return res.json();
        })
        .then(data => processHighlightData(data))
        .catch(() => {
            return fetch(sheetUrl)
                .then(res => res.json())
                .then(data => processHighlightData(data))
                .catch(err => console.warn('Không thể tải voucher highlight:', err));
        });
}

function processHighlightData(data) {
    if (!Array.isArray(data)) return null;

    // Tìm dòng voucher có is_highlight = true
    const item = data.find(v => {
        const val = v.is_highlight ?? v.IS_HIGHLIGHT ?? v.isHighlight;
        return String(val).trim().toLowerCase() === 'true' || val === 1 || val === true;
    });

    if (item) {
        // Lấy URL ảnh từ các cột tương ứng trong GG Sheet/JSON (url_img, urlImg, image, banner, img, v.v.)
        let rawImg = (item.url_img || item.URL_IMG || item.urlImg || item.image || item.IMAGE || item.banner || item.img || '').toString().trim();
        if (rawImg.startsWith('[') && rawImg.endsWith(']')) {
            rawImg = rawImg.slice(1, -1).trim();
        }

        highlightVoucherObj = {
            code: String(item.code || '').trim().toUpperCase(),
            title: String(item.title || item.code || ''),
            desc: String(item.desc || ''),
            minOrder: Number(String(item.minOrder || 0).replace(/[^0-9]/g, '')) || 0,
            urlImg: rawImg // Lưu URL ảnh tương ứng từ dữ liệu
        };

        // Render lại giao diện chi tiết sản phẩm nếu sản phẩm đã nạp xong
        if (currentProduct && typeof renderProductContent === 'function') {
            const urlParams = new URLSearchParams(window.location.search);
            const colorParam = urlParams.get('color') || '';
            let colorIdx = 0;
            if (colorParam) {
                const numMatch = colorParam.match(/\d+/);
                if (numMatch) colorIdx = Math.max(0, parseInt(numMatch[0], 10) - 1);
            }
            renderProductContent(currentProduct, colorIdx);
        }
    }
    return highlightVoucherObj;
}

function initProductPage() {
    const urlParams = new URLSearchParams(window.location.search);
    const productParam = urlParams.get('product');
    const colorParam = urlParams.get('color');

    if (!productParam) {
        window.location.href = '../index.html';
        return;
    }

    const productId = String(productParam).trim().toLowerCase();
    currentProduct = originalProducts.find(item => String(item.id).toLowerCase() === productId);

    if (currentProduct) {
        document.title = `${currentProduct.name} | INSIDE+`;
        document.getElementById('breadcrumb-product-name').innerText = currentProduct.name;
        document.getElementById('breadcrumb-category').innerText = currentProduct.category || "SẢN PHẨM";

        let colorIdx = 0;
        if (colorParam) {
            const numMatch = colorParam.match(/\d+/);
            if (numMatch) colorIdx = Math.max(0, parseInt(numMatch[0], 10) - 1);
            if (colorIdx >= currentProduct.colors.length) colorIdx = 0;
        }

        addProductToViewed(currentProduct);
        renderProductContent(currentProduct, colorIdx);
        renderRecentViewedSlider(currentProduct.id);
    } else {
        document.getElementById('product-content-body').innerHTML = `<h3 class="text-center w-full col-span-full py-20 text-slate-500">Sản phẩm không tồn tại hoặc đã bị xóa.</h3>`;
    }
}

function renderProductContent(p, colorIdx) {
    const activeColor = p.colors && p.colors[colorIdx] ? p.colors[colorIdx] : p.colors[0];
    const availableSizes = activeColor.sizes || [];
    currentGalleryImages = activeColor.images || [];
    const hasDiscount = p.originalPrice && Number(p.originalPrice) > Number(p.price);
    const discountPercent = hasDiscount ? Math.round((1 - Number(p.price) / Number(p.originalPrice)) * 100) : 0;

    if (!currentSelectedSize || !availableSizes.some(s => s.name === currentSelectedSize)) {
        const firstAvailable = availableSizes.find(s => !s.outOfStock);
        currentSelectedSize = firstAvailable ? firstAvailable.name : (availableSizes.length > 0 ? availableSizes[0].name : null);
    }

    const selectedSizeObj = availableSizes.find(s => s.name === currentSelectedSize);
    let stockBadgeHtml = '';
    let maxStock = 999;

    if (selectedSizeObj) {
        const isOutOfStock = selectedSizeObj.outOfStock || selectedSizeObj.stock === 0;
        maxStock = selectedSizeObj.stock !== undefined ? selectedSizeObj.stock : (isOutOfStock ? 0 : 50);

        if (isOutOfStock || maxStock === 0) {
            stockBadgeHtml = `<span class="text-red-600 font-bold text-sm sm:text-base">Hết hàng</span>`;
            isBtnDisabled = true;
        } else if (quickAddToCartQty > maxStock) {
            stockBadgeHtml = `<span class="text-red-600 font-bold text-sm sm:text-base">Chỉ còn ${maxStock} sản phẩm trong kho</span>`;
            isBtnDisabled = true;
        } else if (maxStock < 20) {
            stockBadgeHtml = `<span class="text-amber-600 font-bold text-sm sm:text-base">Sắp hết hàng</span>`;
            isBtnDisabled = false;
        } else {
            stockBadgeHtml = `<span class="text-emerald-600 font-bold text-sm sm:text-base"></span>`;
            isBtnDisabled = false;
        }
    }

    const isSelectedSizeOutOfStock = selectedSizeObj ? (selectedSizeObj.outOfStock || selectedSizeObj.stock === 0) : false;
    const isAllSizesOutOfStock = availableSizes.length > 0 && availableSizes.every(s => (s.outOfStock || s.stock === 0));
    const showOutOfStockBtn = isSelectedSizeOutOfStock || isAllSizesOutOfStock;

    // HIỂN THỊ HTML HÌNH ẢNH
    const imagesHtml = `
    <div class="block sm:hidden -mx-4 -mt-2 sm:mx-0 sm:mt-0 mb-6">
        <div class="relative w-full aspect-[3/4] bg-slate-100 overflow-hidden mb-3" onclick="openGalleryModal(window.currentMobileImgIdx || 0)">
            <img id="mobile-main-img" src="${activeColor.images[0] || ''}" class="w-full h-full object-cover">
            <button onclick="event.stopPropagation(); openGalleryModal(window.currentMobileImgIdx || 0)" class="zoom-icon-btn !opacity-100 !scale-100"><i data-lucide="search" class="w-4 h-4 text-slate-800"></i></button>
        </div>
        <div class="flex gap-2.5 overflow-x-auto px-4 no-scrollbar">
            ${(activeColor.images || []).map((img, imgIdx) => `
                <button onclick="changeMobileMainImage('${img}',${imgIdx})" class="mobile-thumb-btn flex-none w-16 aspect-[3/4] bg-slate-100 overflow-hidden border-b-2 transition-all pb-0.5 ${imgIdx === 0 ? 'border-slate-900 opacity-100' : 'border-transparent opacity-50'}">
                    <img src="${img}" class="w-full h-full object-cover">
                </button>
            `).join('')}
        </div>
    </div>
    <div class="hidden sm:grid grid-cols-2 gap-4">
        ${(activeColor.images || []).map((img, imgIdx) => `
            <div class="product-detail-img-container aspect-[4/5] bg-slate-100 shadow-sm" onclick="openGalleryModal(${imgIdx})">
                <img src="${img}" class="w-full h-full object-cover">
                <button onclick="event.stopPropagation(); openGalleryModal(${imgIdx})" class="zoom-icon-btn"><i data-lucide="search" class="w-4 h-4 text-slate-800"></i></button>
            </div>
        `).join('')}
    </div>`;

    // HIỂN THỊ MÀU & SIZE
    const colorsHtml = (p.colors || []).map((c, cIdx) => {
        const cIsAllOutOfStock = c.sizes && c.sizes.length > 0 && c.sizes.every(s => Boolean(s.outOfStock) || s.stock === 0);
        const strikeClass = cIsAllOutOfStock ? 'color-out-of-stock' : '';
        const activeClass = cIdx === colorIdx ? 'ring-2 ring-slate-900 ring-offset-2' : '';
        return `<div class="color-btn-wrapper p-0.5"><button onclick="changeProductColor(${cIdx})" class="w-6 h-6 rounded-full border border-slate-300 transition-all relative ${strikeClass} ${activeClass}" style="background-color: ${c.hex};" title="${c.name}"></button></div>`;
    }).join('');

    const sizesHtml = availableSizes.map(s => {
        const isSelected = currentSelectedSize === s.name;
        const isOutOfStock = s.outOfStock || s.stock === 0;
        const btnStyle = isOutOfStock ? (isSelected ? 'bg-slate-100 text-slate-400 border-slate-900 ring-2 ring-slate-900' : 'bg-slate-100 text-slate-300 border-slate-200') : (isSelected ? 'bg-slate-950 text-white border-slate-950' : 'bg-white text-slate-800 border-slate-200 hover:border-slate-900');
        return `<button onclick="currentSelectedSize='${s.name}'; renderProductContent(currentProduct, ${colorIdx})" class="w-10 h-10 border text-[14px] transition flex items-center justify-center ${btnStyle}">${s.name}</button>`;
    }).join('');

    // KHÔI PHỤC FULL NÚT MUA VÀ CHÍNH SÁCH
    const activeShopeeUrl = activeColor.shopeeUrl || "https://shopee.vn";
    const activeTiktokUrl = activeColor.tiktokUrl || "https://tiktok.com";

    const actionBtnHtml = showOutOfStockBtn ?
        '<button disabled class="w-full bg-[#e2e8f0] text-[#64748b] py-4 px-6 font-bold text-base sm:text-xl uppercase tracking-widest pointer-events-none cursor-not-allowed text-center">HẾT HÀNG!</button>' :
        `<div class="flex items-center gap-3">
            <div class="flex items-center border border-slate-300 bg-white px-3 py-2.5">
                <button onclick="changeQty(-1)" class="px-2 text-base sm:text-xl font-medium text-slate-700 hover:text-black">-</button>
                <span id="qty-input-val" class="px-3 sm:px-4 text-base sm:text-xl font-medium text-slate-900">${currentQuantity}</span>
                <button onclick="changeQty(1)" class="px-2 text-base sm:text-xl font-medium text-slate-700 hover:text-black">+</button>
            </div>
            <button onclick="addToCart(${colorIdx})" class="flex-1 bg-slate-950 text-white py-3.5 px-6 font-bold text-sm sm:text-base uppercase tracking-widest hover:bg-slate-800 transition text-center">Thêm vào giỏ hàng</button>
        </div>
        <div class="space-y-2 pt-1">
            <a href="${activeShopeeUrl}" target="_blank" class="w-full bg-[#EE4D2D] text-white py-3.5 px-6 font-bold text-sm sm:text-base uppercase tracking-widest flex items-center justify-center gap-2 hover:opacity-90 transition">MUA TRÊN SHOPEE MALL</a>
            <a href="${activeTiktokUrl}" target="_blank" class="w-full bg-slate-950 text-white py-3.5 px-6 font-bold text-sm sm:text-base uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-slate-800 transition">MUA TRÊN TIKTOK SHOP</a>
        </div>`;

    const policyHtml = `
    <div class="bg-slate-50 border border-slate-100 rounded-none p-4 my-6 space-y-3.5">
        <div class="flex items-center gap-3 text-sm sm:text-lg font-medium text-slate-800">
            <i data-lucide="truck" class="w-4 h-4 text-slate-700 shrink-0"></i>
            <span>Miễn phí vận chuyển đơn từ 399.000 đ.</span>
        </div>
        <div class="border-t border-slate-200/60 pt-3 flex items-center gap-3 text-sm sm:text-lg font-medium text-slate-800">
            <i data-lucide="rotate-ccw" class="w-4 h-4 text-slate-700 shrink-0"></i>
            <span>Miễn phí đổi trả trong 60 ngày</span>
        </div>
        <div class="border-t border-slate-200/60 pt-3 flex items-center gap-3 text-sm sm:text-lg font-medium text-slate-800">
            <i data-lucide="package-check" class="w-4 h-4 text-slate-700 shrink-0"></i>
            <span>Kiểm tra hàng trước khi thanh toán</span>
        </div>
    </div>`;

    // Đọc thông tin voucher từ object
    const voucherTitle = highlightVoucherObj ? highlightVoucherObj.title : 'GIẢM 50.000Đ';
    const voucherCode = highlightVoucherObj ? highlightVoucherObj.code : 'INSIDE50';
    const voucherDesc = highlightVoucherObj
        ? (highlightVoucherObj.desc || (highlightVoucherObj.minOrder > 0 ? `Đơn hàng tối thiểu ${highlightVoucherObj.minOrder.toLocaleString('vi-VN')}đ` : 'Áp dụng cho mọi đơn hàng'))
        : 'Đơn hàng tối thiểu 300.000đ';

    // Lấy URL ảnh từ voucher đính kèm trong GG Sheet / JSON, nếu không có mới dùng ảnh mặc định
    const fashionImg = (highlightVoucherObj && highlightVoucherObj.urlImg)
        ? highlightVoucherObj.urlImg
        : 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&q=80&w=600';

    const highlightBannerHtml = highlightVoucherObj ? `
    <div class="w-full my-6 select-none pointer-events-none font-['Montserrat'] shadow-md overflow-hidden border border-slate-200/80">
        <div class="grid grid-cols-12 min-h-[190px] sm:min-h-[220px]">
            
            <!-- BÊN TRÁI: KHỐI THÔNG TIN CĂN GIỮA -->
            <div class="col-span-7 sm:col-span-8 bg-[#f8f6f0] text-slate-900 p-5 sm:p-8 flex flex-col justify-center items-start space-y-3">
                <div>
                    <span class="text-[9px] sm:text-[11px] font-extrabold uppercase tracking-[0.2em] text-slate-500 block">DAILY VOUCHER</span>
                    <h3 class="text-xl sm:text-3xl lg:text-4xl font-black uppercase tracking-tight text-[#ea580c] leading-none mt-1">
                        ${voucherTitle}
                    </h3>
                </div>

                <div>
                    <span class="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-[#ea580c] block mb-0.5">INSIDE+ DAILY OFFER</span>
                    <p class="text-[10px] sm:text-[12px] text-slate-500 font-semibold leading-tight line-clamp-2">
                        ${voucherDesc}
                    </p>
                </div>

                <div class="pt-1">
                    <div class="inline-block bg-[#1c2e24] text-white text-[9px] sm:text-[11px] font-black uppercase tracking-widest px-3 py-1.5">
                        VOUCHER DISCOUNT
                    </div>
                </div>
            </div>

            <!-- BÊN PHẢI: KHUNG TỐI CÓ VÒNG TRÒN ẢNH VÀ MÃ CODE SÁT GÓC -->
            <div class="col-span-5 sm:col-span-4 bg-[#1c2e24] text-white relative p-3 sm:p-4 flex items-center justify-center overflow-hidden">
                
                <!-- Vòng tròn ảnh lớn đặt chính giữa -->
                <div class="w-36 h-36 sm:w-40 sm:h-40 lg:w-44 lg:h-44 rounded-full overflow-hidden border-2 border-white/20 shadow-lg relative shrink-0 -mt-2">
                    <img src="${fashionImg}" alt="Voucher Image" class="w-full h-full object-cover object-top">
                </div>

                <!-- Mã CODE chuyển sát góc dưới bên phải không bị che hay đè vào ảnh -->
                <div class="absolute bottom-1.5 right-2 sm:bottom-1.5 sm:right-2.5 z-20">
                    <span class="text-[8px] sm:text-[10px] font-mono font-bold tracking-widest text-emerald-200/90 uppercase">
                        CODE : ${voucherCode}
                    </span>
                </div>

            </div>

        </div>
    </div>
` : '';

    // IN VÀO DOM
    const container = document.getElementById('product-content-body');
    if (container) {
        window.currentMobileImgIdx = 0;
        container.innerHTML = `
        <div class="lg:col-span-8 flex flex-col">${imagesHtml}</div>
        <div class="lg:col-span-4 flex flex-col space-y-6 sticky top-28 h-fit">
            <div>
                <span class="inline-block bg-[#f1f2f4] text-[#3e4756] text-[12px] font-bold uppercase tracking-widest px-3 py-1.5 mb-2.5">${p.category || 'INSIDE+'}</span>
                <h2 class="text-xl sm:text-2xl font-medium text-slate-900 mb-3">${p.name}</h2>
                <div class="flex items-center gap-2.5 flex-wrap">
                    <span class="text-xl font-medium text-slate-900">${p.price.toLocaleString('vi-VN')}đ</span>
                    ${hasDiscount ? `
                        <span class="text-base sm:text-lg text-slate-400 line-through font-normal">${p.originalPrice.toLocaleString('vi-VN')}đ</span>
                        <span class="bg-[#f1f3f9] text-[#556b92] font-semibold text-base px-1.5 py-0.5 rounded-xs">
                            -${discountPercent}%
                        </span>
                    ` : ''}
                </div>
            </div>
            
            <div class="space-y-2" id="size-selection-container">
                <span class="text-base sm:text-lg font-medium text-slate-700">Màu: <span class="font-semibold">${(activeColor.name || '').toUpperCase()}</span></span>
                <div class="flex gap-2 items-center">${colorsHtml}</div>
            </div>
            
            <!-- KHU VỰC SIZE -->
            <div class="space-y-2.5">
                <div class="flex items-center gap-2">
                    <span class="text-base sm:text-lg font-medium text-slate-700">Kích cỡ: <span class="font-semibold text-slate-900">${currentSelectedSize || ''}</span></span>
                    ${stockBadgeHtml}
                </div>
                <div class="flex gap-2 flex-wrap">${sizesHtml}</div>
            </div>

            <!-- THÔNG TIN, GIỚI THIỆU SẢN PHẨM & HƯỚNG DẪN CHỌN SIZE -->
            <div class="border-t border-slate-200 pt-1">
                <button onclick="openInfoDrawer()" class="w-full py-3.5 flex items-center justify-between border-b border-slate-100 text-base sm:text-lg text-slate-800 hover:text-slate-600 transition">
                    <span>Thông tin sản phẩm</span>
                    <i data-lucide="chevron-right" class="w-5 h-5 text-slate-400"></i>
                </button>
                <button onclick="openIntroDrawer()" class="w-full py-3.5 flex items-center justify-between border-b border-slate-100 text-base sm:text-lg text-slate-800 hover:text-slate-600 transition">
                    <span>Giới thiệu sản phẩm</span>
                    <i data-lucide="chevron-right" class="w-5 h-5 text-slate-400"></i>
                </button>
                <button onclick="openSizeModal()" class="w-full py-3.5 flex items-center justify-between border-b border-slate-100 text-base sm:text-lg text-slate-800 hover:text-slate-600 transition">
                    <span>Hướng dẫn chọn size</span>
                    <i data-lucide="chevron-right" class="w-5 h-5 text-slate-400"></i>
                </button>
            </div>

            <!-- NỔI BẬT VOUCHER HIGHLIGHT (CHỈ XEM) -->
            ${highlightBannerHtml}

            <div class="space-y-3 pt-2">${actionBtnHtml}</div>
            ${policyHtml}
        </div>`;
        if (window.lucide) lucide.createIcons({ root: container });
    }
}

function changeProductColor(colorIdx) {
    renderProductContent(currentProduct, colorIdx);
    const prefix = currentProduct.category === 'sock' ? 'CS' : currentProduct.category === 'tshirt' ? 'CT' : 'CI';
    const newColorCode = prefix + String(colorIdx + 1).padStart(2, '0');
    const newUrl = `?product=${currentProduct.id.toUpperCase()}&color=${newColorCode}`;
    window.history.replaceState(null, '', newUrl);
}

function changeQty(delta) {
    currentQuantity = Math.max(1, currentQuantity + delta);
    document.getElementById('qty-input-val').innerText = currentQuantity;
}

function changeMobileMainImage(imgUrl, imgIdx) {
    const mainImg = document.getElementById('mobile-main-img');
    if (mainImg) {
        mainImg.src = imgUrl;
        window.currentMobileImgIdx = imgIdx;
    }
    const thumbs = document.querySelectorAll('.mobile-thumb-btn');
    thumbs.forEach((btn, idx) => {
        if (idx === imgIdx) { btn.classList.remove('border-transparent', 'opacity-50'); btn.classList.add('border-slate-900', 'opacity-100'); }
        else { btn.classList.remove('border-slate-900', 'opacity-100'); btn.classList.add('border-transparent', 'opacity-50'); }
    });
}

// KHÔI PHỤC CHỨC NĂNG THÊM GIỎ HÀNG
function addToCart(colorIdx) {
    const p = currentProduct;
    if (!p) return;
    const activeColor = p.colors[colorIdx];

    if (!currentSelectedSize) {
        const sizeBox = document.getElementById('size-selection-container');
        if (sizeBox) {
            let errorTip = document.getElementById('size-error-tooltip');
            if (!errorTip) {
                errorTip = document.createElement('div');
                errorTip.id = 'size-error-tooltip';
                errorTip.className = 'absolute -top-10 left-0 bg-[#222] text-white text-[11px] font-bold px-3 py-1.5 shadow-lg tracking-wide z-20 flex items-center gap-1 animate-bounce';
                errorTip.innerHTML = `Vui lòng chọn kích cỡ`;
                sizeBox.style.position = 'relative';
                sizeBox.appendChild(errorTip);
                setTimeout(() => errorTip.remove(), 2500);
            }
        }
        return;
    }

    const newItem = {
        productId: p.id,
        name: p.name,
        category: p.category || 'INSIDE',
        price: p.price,
        image: activeColor.images[0],
        colorName: activeColor.name,
        size: currentSelectedSize,
        quantity: currentQuantity,
        colorsData: p.colors
    };

    if (typeof cartItems !== 'undefined') {
        const existingIndex = cartItems.findIndex(i => i.productId === newItem.productId && i.colorName === newItem.colorName && i.size === newItem.size);
        if (existingIndex > -1) {
            cartItems[existingIndex].quantity += currentQuantity;
        } else {
            cartItems.push(newItem);
        }
    }

    if (typeof updateCartBadge === 'function') updateCartBadge();
    showAddedNotification(newItem);
}

function showAddedNotification(item) {
    const existingPopup = document.getElementById('added-toast-popup');
    if (existingPopup) existingPopup.remove();

    const toast = document.createElement('div');
    toast.id = 'added-toast-popup';
    toast.className = 'fixed top-24 right-6 z-[200] bg-white border border-slate-200 shadow-2xl p-4 w-80 animate-fade-in';
    toast.innerHTML = `
        <div class="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <span class="text-sm sm:text-base font-black uppercase text-slate-900 tracking-wider">Đã thêm vào giỏ hàng</span>
            <button onclick="document.getElementById('added-toast-popup').remove(); if(typeof updateCartBadge==='function') updateCartBadge();" class="text-slate-400 hover:text-slate-900"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="flex gap-3 items-center mb-4">
            <img src="${item.image}" loading="lazy" class="w-14 h-16 object-cover bg-slate-100">
            <div>
                <h4 class="font-bold text-sm sm:text-base uppercase text-slate-900 line-clamp-1">${item.name}</h4>
                <p class="text-[13px] text-slate-500 mt-0.5">${item.colorName} | S: ${item.size} | SL: ${item.quantity}</p>
            </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
            <button onclick="document.getElementById('added-toast-popup').remove(); if(typeof updateCartBadge==='function') updateCartBadge();" class="w-full bg-white border border-slate-300 text-slate-800 py-2.5 font-bold text-[13px] uppercase tracking-wider hover:border-slate-900 transition">Đóng</button>
            <button onclick="document.getElementById('added-toast-popup').remove(); if(typeof updateCartBadge==='function') updateCartBadge(); openCartModal();" class="w-full bg-slate-900 text-white py-2.5 font-bold text-[13px] uppercase tracking-wider hover:bg-slate-800 transition">Xem giỏ hàng</button>
        </div>
    `;
    document.body.appendChild(toast);
    if (window.lucide) lucide.createIcons({ root: toast });
}

function openGalleryModal(index) {
    if (!currentGalleryImages || currentGalleryImages.length === 0) return;
    currentGalleryIndex = index;
    updateGalleryModalView();
    document.getElementById('gallery-modal').classList.remove('hidden');
    if (window.lucide) lucide.createIcons({ root: document.getElementById('gallery-modal') });
}

function closeGalleryModal() { document.getElementById('gallery-modal').classList.add('hidden'); }

function updateGalleryModalView() {
    const imgEl = document.getElementById('gallery-modal-img');
    const counterEl = document.getElementById('gallery-counter');
    if (imgEl) imgEl.src = currentGalleryImages[currentGalleryIndex];
    if (counterEl) counterEl.innerText = `${currentGalleryIndex + 1}/${currentGalleryImages.length}`;
}

function prevGalleryImage() {
    currentGalleryIndex = (currentGalleryIndex > 0) ? currentGalleryIndex - 1 : currentGalleryImages.length - 1;
    updateGalleryModalView();
}

function nextGalleryImage() {
    currentGalleryIndex = (currentGalleryIndex < currentGalleryImages.length - 1) ? currentGalleryIndex + 1 : 0;
    updateGalleryModalView();
}

function openInfoDrawer() {
    const p = currentProduct;
    if (!p) return;
    const guides = (p.usageGuideText && p.usageGuideText.length > 0) ? p.usageGuideText : ["Giặt máy chế độ nhẹ, nhiệt độ thường.", "Không dùng hóa chất tẩy.", "Phơi trong bóng mát.", "Sấy khô ở nhiệt độ thấp."];
    const contentEl = document.getElementById('info-drawer-content');
    if (contentEl) {
        contentEl.innerHTML = `
        <div class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 pb-4 border-b border-slate-100"><span class="font-bold">Mã SP</span><span>${p.id.toUpperCase()}</span><span class="font-bold">Chất liệu</span><span>${p.materialText || 'Premium Cotton'}</span></div>
        <div class="pt-4 space-y-3"><h4 class="font-bold text-base">Mô tả sản phẩm</h4><p class="text-slate-600">${p.descriptionText || 'Sản phẩm INSIDE+ Concept.'}</p></div>
        <div class="pt-4 space-y-3"><h4 class="font-bold text-base">Hướng dẫn sử dụng</h4><ul class="space-y-2 text-slate-600 list-disc pl-4">${guides.map(i => `<li>${i}</li>`).join('')}</ul></div>`;
    }
    document.getElementById('info-drawer').classList.remove('hidden');
    setTimeout(() => { document.getElementById('info-overlay').classList.remove('opacity-0'); document.getElementById('info-panel').classList.remove('translate-x-full'); }, 10);
}

function closeInfoDrawer() {
    document.getElementById('info-overlay').classList.add('opacity-0');
    document.getElementById('info-panel').classList.add('translate-x-full');
    setTimeout(() => { document.getElementById('info-drawer').classList.add('hidden'); }, 300);
}

function openIntroDrawer() {
    const p = currentProduct;
    if (!p) return;
    const imagesToDisplay = (p.introImages && p.introImages.length > 0) ? p.introImages : (p.colors && p.colors[0] ? p.colors[0].images : []);
    const contentEl = document.getElementById('intro-drawer-content');
    if (contentEl) { contentEl.innerHTML = imagesToDisplay.map((img, idx) => `<img src="${img}" class="w-full h-auto block object-cover px-3 ${idx === 0 ? 'pt-3' : ''}">`).join(''); }
    document.getElementById('intro-drawer').classList.remove('hidden');
    setTimeout(() => { document.getElementById('intro-overlay').classList.remove('opacity-0'); document.getElementById('intro-panel').classList.remove('translate-x-full'); }, 10);
}

function closeIntroDrawer() {
    document.getElementById('intro-overlay').classList.add('opacity-0');
    document.getElementById('intro-panel').classList.add('translate-x-full');
    setTimeout(() => { document.getElementById('intro-drawer').classList.add('hidden'); }, 300);
}

function openSizeModal(category) {
    const modal = document.getElementById('size-modal');
    const overlay = document.getElementById('size-overlay');
    const panel = document.getElementById('size-panel');
    const imgEl = document.getElementById('size-guide-img');
    if (!modal) return;

    if (imgEl) {
        const cat = String(category || (typeof currentProduct !== 'undefined' && currentProduct?.category) || 'inside').trim().toLowerCase();

        if (cat === 'sock') {
            imgEl.src = 'https://res.cloudinary.com/puyb3jyd/image/upload/v1795933093/Sock-Size-Guide.png';
        } else if (cat === 'tshirt' || cat === 't-shirt') {
            imgEl.src = 'https://res.cloudinary.com/puyb3jyd/image/upload/v1795933102/Inside-Size-Guide.png';
        } else {
            imgEl.src = 'https://res.cloudinary.com/puyb3jyd/image/upload/v1795933102/Inside-Size-Guide.png';
        }
    }

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons({ root: modal });
    setTimeout(() => {
        if (overlay) overlay.classList.remove('opacity-0');
        if (panel) panel.classList.remove('translate-x-full');
    }, 10);
}

function closeSizeModal() {
    const modal = document.getElementById('size-modal');
    const overlay = document.getElementById('size-overlay');
    const panel = document.getElementById('size-panel');
    if (!modal) return;

    if (overlay) overlay.classList.add('opacity-0');
    if (panel) panel.classList.add('translate-x-full');
    setTimeout(() => {
        modal.classList.add('hidden');
    }, 300);
}

function toggleChatMenu() {
    const group = document.getElementById('social-links-group');
    const icon = document.getElementById('chat-icon');
    group.classList.toggle('hidden');
    icon.setAttribute('data-lucide', !group.classList.contains('hidden') ? 'x' : 'message-circle');
    if (window.lucide) lucide.createIcons({ root: document.getElementById('main-chat-btn') });
}

function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// LỊCH SỬ ĐÃ XEM
// 1. Xác định tiền tố màu dựa trên danh mục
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

// 2. Lấy đường dẫn trang danh mục tương ứng
function getCategoryPageUrl(category) {
    const cleanCat = String(category || '').trim().toLowerCase();
    if (cleanCat === 'sock') return '../SOCK/sock.html';
    if (cleanCat === 'tshirt') return '../TSHIRT/tshirt.html';
    return '../INSIDE/inside.html';
}

// 3. Lưu sản phẩm vào lịch sử đã xem
function addProductToViewed(product) {
    let viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    viewed = viewed.filter(p => p.id !== product.id);
    viewed.unshift({
        id: product.id,
        name: product.name,
        price: product.price,
        originalPrice: product.originalPrice,
        category: product.category || 'inside', // Lưu đúng danh mục
        pageUrl: getCategoryPageUrl(product.category),
        images: product.colors && product.colors[0] ? product.colors[0].images : [],
        colors: product.colors
    });
    if (viewed.length > 8) {
        viewed = viewed.slice(0, 8);
    }
    localStorage.setItem('viewed_products', JSON.stringify(viewed));
}

function checkColorOutOfStock(colorObj) {
    if (!colorObj) return false;
    // Kiểm tra c.outOfStock trực tiếp ở cấp màu
    if (Boolean(colorObj.outOfStock)) return true;

    // Kiểm tra danh sách kích cỡ thuộc màu
    if (Array.isArray(colorObj.sizes) && colorObj.sizes.length > 0) {
        return colorObj.sizes.every(s => Boolean(s.outOfStock) || s.stock === 0);
    }
    return false;
}

function renderRecentViewedSlider(currentProductId) {
    const viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    const container = document.getElementById('recent-viewed-slider');
    if (!container) return;

    const viewedFiltered = viewed.filter(p => p.id !== currentProductId);

    if (viewedFiltered.length === 0) {
        container.innerHTML = '<p class="text-sm sm:text-base text-slate-400 font-bold uppercase tracking-wider py-4">Chưa có sản phẩm nào khác đã xem.</p>';
        updateRecentSliderArrows();
        return;
    }

    container.innerHTML = viewedFiltered.map(p => {
        const img1 = (p.images && p.images[0]) || '';
        const img2 = (p.images && p.images[1]) || img1;
        const hasDiscount = p.originalPrice && p.originalPrice > p.price;
        const discountPercent = hasDiscount ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;
        const productCat = p.category || 'inside';

        const colorsDots = (p.colors || []).map((c, cIdx) => {
            const isColorOutOfStock = checkColorOutOfStock(c);
            const strikeClass = isColorOutOfStock ? 'color-out-of-stock' : '';
            const activeStyle = cIdx === 0 ? 'ring-2 ring-slate-900 ring-offset-2' : '';

            return `<button onclick="event.stopPropagation(); changeRecentThumbColor('${p.id}', ${cIdx})" 
                data-color-idx="${cIdx}"
                class="recent-color-btn-${p.id} w-5 sm:w-6 h-5 sm:h-6 relative rounded-full border border-slate-300 transition-all ${activeStyle} ${strikeClass}" 
                style="background-color: ${c.hex};" title="${c.name}"></button>`;
        }).join('');

        return `<div id="recent-card-${p.id}" data-selected-color="0" class="flex-none w-[calc(50%-12px)] lg:w-[calc(25%-18px)] group cursor-pointer" onclick="navigateToProduct('${p.id}', '${productCat}', Number(this.getAttribute('data-selected-color') || 0))">
            <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden mb-3">
                <img id="recent-thumb-${p.id}" src="${img1}" loading="lazy" data-img1="${img1}" data-img2="${img2}" 
                onmouseenter="this.src=this.getAttribute('data-img2'); this.classList.add('scale-105');" 
                onmouseleave="this.src=this.getAttribute('data-img1'); this.classList.remove('scale-105');" 
                class="w-full h-full object-cover transition-transform duration-500 ease-out transform">
            </div>
            
            <div class="flex items-center gap-2 px-1.5 py-1 mb-1 flex-wrap" onclick="event.stopPropagation()">${colorsDots}</div>
            
            <h4 class="font-medium text-slate-900 text-sm sm:text-lg tracking-tight mb-1.5">${p.name}</h4>
            
            <div class="flex items-center gap-2">
                <span class="text-sm sm:text-lg text-slate-900 font-normal">${p.price.toLocaleString('vi-VN')}đ</span>
                ${hasDiscount ? `
                    <span class="text-xs sm:text-base text-slate-400 line-through font-normal">${p.originalPrice.toLocaleString('vi-VN')}đ</span>
                    <span class="bg-[#f1f3f9] text-[#556b92] font-semibold text-[11px] sm:text-[13px] px-1.5 py-0.5 rounded-xs">-${discountPercent}%</span>
                ` : ''}
            </div>
        </div>`;
    }).join('');

    setTimeout(updateRecentSliderArrows, 50);
}

function changeRecentThumbColor(id, colorIdx) {
    const viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    const p = viewed.find(item => item.id === id) || originalProducts.find(item => item.id === id);
    if (!p || !p.colors || !p.colors[colorIdx]) return;

    const targetColor = p.colors[colorIdx];
    const imgEl = document.getElementById('recent-thumb-' + id);
    if (imgEl) {
        const newImg1 = targetColor.images[0] || '';
        const newImg2 = targetColor.images[1] || newImg1;
        imgEl.src = newImg1;
        imgEl.setAttribute('data-img1', newImg1);
        imgEl.setAttribute('data-img2', newImg2);
    }

    const cardEl = document.getElementById('recent-card-' + id);
    if (cardEl) cardEl.setAttribute('data-selected-color', colorIdx);

    document.querySelectorAll(`.recent-color-btn-${id}`).forEach(btn => {
        const btnIdx = parseInt(btn.getAttribute('data-color-idx'), 10);
        if (btnIdx === colorIdx) {
            btn.classList.add('ring-2', 'ring-slate-900', 'ring-offset-2');
        } else {
            btn.classList.remove('ring-2', 'ring-slate-900', 'ring-offset-2');
        }
    });
}

function scrollRecentSlider(direction) {
    const container = document.getElementById('recent-viewed-slider');
    if (!container) return;
    const scrollAmount = container.clientWidth;
    container.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
}

function updateRecentSliderArrows() {
    const container = document.getElementById('recent-viewed-slider');
    const prevBtn = document.getElementById('viewed-slider-prev');
    const nextBtn = document.getElementById('viewed-slider-next');
    if (!container || !prevBtn || !nextBtn) return;

    const isScrollable = container.scrollWidth > container.clientWidth;
    if (!isScrollable) {
        prevBtn.disabled = true;
        prevBtn.className = "text-slate-300 cursor-not-allowed transition"; // Màu nhạt
        nextBtn.disabled = true;
        nextBtn.className = "text-slate-300 cursor-not-allowed transition"; // Màu nhạt
        return;
    }

    // Kiểm tra nút Lùi (prev)
    if (container.scrollLeft <= 5) {
        prevBtn.disabled = true;
        prevBtn.className = "text-slate-300 cursor-not-allowed transition"; // Màu nhạt khi không lùi được nữa
    } else {
        prevBtn.disabled = false;
        prevBtn.className = "text-slate-900 cursor-pointer transition hover:opacity-75"; // Màu đậm khi dùng được
    }

    // Kiểm tra nút Tiến (next)
    if (container.scrollLeft + container.clientWidth >= container.scrollWidth - 5) {
        nextBtn.disabled = true;
        nextBtn.className = "text-slate-300 cursor-not-allowed transition"; // Màu nhạt khi hết ảnh để tiến
    } else {
        nextBtn.disabled = false;
        nextBtn.className = "text-slate-900 cursor-pointer transition hover:opacity-75"; // Màu đậm khi dùng được
    }
}

// 2. Các hàm Menu Mobile
function clearAllBoldActiveStates() {
    document.querySelectorAll('.btn-bold-active, .active-bold').forEach(el => el.classList.remove('btn-bold-active', 'active-bold'));
}

function handleMenuBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

function handleCloseDrawerBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

function handleDrawerNavItemClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

function handleLogoClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
}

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

// 3. Các hàm Modal Tìm Kiếm
let savedScrollPositionY = 0;

function handleSearchBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    openSearchModal();
}

function handleCloseSearchBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    closeSearchModal();
}

function openSearchModal() {
    const searchModal = document.getElementById('search-modal');
    if (!searchModal) return;

    savedScrollPositionY = window.scrollY;
    searchModal.classList.remove('is-closing', 'hidden');
    searchModal.scrollTop = 0;

    document.body.classList.add('drawer-open');
    document.body.style.top = `-${savedScrollPositionY}px`;

    const input = document.getElementById('search-input');
    if (input) {
        input.value = '';
        handleSearchInput('');
        setTimeout(() => input.focus(), 250);
    }
    if (window.lucide) lucide.createIcons({ root: searchModal });
}

function closeSearchModal() {
    const searchModal = document.getElementById('search-modal');
    if (!searchModal || searchModal.classList.contains('hidden')) return;

    searchModal.classList.add('is-closing');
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
        container.innerHTML = '<p class="col-span-full text-center text-sm sm:text-lg text-slate-400 font-bold uppercase tracking-wider py-8">Không tìm thấy sản phẩm nào.</p>';
        return;
    }

    container.innerHTML = matches.map(p => {
        const img = (p.colors && p.colors[0] && p.colors[0].images && p.colors[0].images[0]) || '';
        const cat = p.category || 'inside';
        return `
            <div class="group cursor-pointer" onclick="navigateToProduct('${p.id}', '${cat}', 0)">
                <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden border border-slate-100">
                    <img src="${img}" loading="lazy" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105">
                    <span class="absolute top-2 left-2 bg-white/90 backdrop-blur-sm text-[9px] font-black uppercase tracking-widest text-slate-900 px-2 py-0.5">${cat}</span>
                </div>
                <h4 class="font-bold text-slate-900 text-xs sm:text-sm uppercase mt-2 line-clamp-1">${p.name}</h4>
                <p class="text-xs sm:text-sm font-bold text-slate-700">${Number(p.price || 0).toLocaleString('vi-VN')}đ</p>
            </div>
        `;
    }).join('');
    if (window.lucide) lucide.createIcons({ root: container });
}

function navigateToProduct(productId, category, colorIdx = 0) {
    const cleanCat = String(category || '').trim().toLowerCase();
    const formattedProduct = formatProductCode(productId, cleanCat);
    const formattedColor = formatColorCode(colorIdx, cleanCat);

    window.location.href = `../PRODUCT/product.html?product=${encodeURIComponent(formattedProduct)}&color=${encodeURIComponent(formattedColor)}`;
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
        const img1 = (p.images && p.images[0]) || '';

        // Xác định prefix để gọi đúng product.html từ bất kỳ cấp thư mục nào
        const isInSubFolder = window.location.pathname.includes('/PRODUCT/') || window.location.pathname.includes('/product/');
        const prefix = isInSubFolder ? '' : 'PRODUCT/';

        return `<div class="group cursor-pointer" onclick="window.location.href='${prefix}product.html?product=${encodeURIComponent(prodCode)}&color=${encodeURIComponent(colorCode)}'">
            <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden border border-slate-100">
                <img src="${img1}" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105">
                <span class="absolute top-2 left-2 bg-white/90 text-[9px] font-black uppercase text-slate-900 px-2 py-0.5">${p.category || ''}</span>
            </div>
        </div>`;
    }).join('');
    if (window.lucide) lucide.createIcons({ root: container });
}

function clearViewedProducts() {
    localStorage.removeItem('viewed_products');
    renderViewedProducts();
    renderRecentViewedSlider(currentProduct ? currentProduct.id : null);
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

// KHÔI PHỤC KEYDOWN (ESC ĐỂ THOÁT) VÀ TOUCH (VUỐT ĐỂ ĐÓNG)
document.addEventListener('keydown', function (e) {
    const galleryModal = document.getElementById('gallery-modal');
    const isGalleryOpen = galleryModal && !galleryModal.classList.contains('hidden');
    if (isGalleryOpen) {
        if (e.key === 'ArrowLeft') { prevGalleryImage(); return; }
        if (e.key === 'ArrowRight') { nextGalleryImage(); return; }
    }

    if (e.key === 'Escape' || e.key === 'Esc') {
        const quickAddModal = document.getElementById('quick-add-cart-modal');
        if (quickAddModal && !quickAddModal.classList.contains('hidden')) { if (typeof closeQuickAddToCartModal === 'function') closeQuickAddToCartModal(); return; }
        const quickEditDrawer = document.getElementById('quick-edit-drawer');
        if (quickEditDrawer && !quickEditDrawer.classList.contains('hidden')) { if (typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer(); return; }
        const voucherDrawer = document.getElementById('voucher-drawer');
        if (voucherDrawer && !voucherDrawer.classList.contains('hidden')) { if (typeof closeVoucherDrawer === 'function') closeVoucherDrawer(); return; }
        const cartModal = document.getElementById('cart-modal');
        if (cartModal && !cartModal.classList.contains('hidden')) { if (typeof closeCartModal === 'function') closeCartModal(); return; }
        const infoDrawer = document.getElementById('info-drawer');
        if (infoDrawer && !infoDrawer.classList.contains('hidden')) { closeInfoDrawer(); return; }
        const introDrawer = document.getElementById('intro-drawer');
        if (introDrawer && !introDrawer.classList.contains('hidden')) { closeIntroDrawer(); return; }
        if (isGalleryOpen) { closeGalleryModal(); return; }
        const sizeModal = document.getElementById('size-modal');
        if (sizeModal && !sizeModal.classList.contains('hidden')) { closeSizeModal(); return; }
        const searchModal = document.getElementById('search-modal');
        if (searchModal && !searchModal.classList.contains('hidden')) { closeSearchModal(); return; }
    }
});

let touchStartX = 0;
let touchStartY = 0;
let isNativeNavigation = false;

document.addEventListener('touchstart', function (e) {
    const startX = e.touches[0].clientX;
    const windowWidth = window.innerWidth;
    if (startX < 35 || startX > (windowWidth - 35)) { isNativeNavigation = true; return; }
    isNativeNavigation = false;
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
}, { passive: true });

document.addEventListener('touchend', function (e) {
    if (isNativeNavigation) return;
    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const deltaX = touchEndX - touchStartX;
    const deltaY = Math.abs(touchEndY - touchStartY);

    const mobileNav = document.getElementById('mobile-nav-drawer');
    if (mobileNav && !mobileNav.classList.contains('hidden')) {
        if (deltaX < -50 && Math.abs(deltaX) > deltaY) {
            toggleMobileNavDrawer();
            clearAllBoldActiveStates();
            return;
        }
    }

    const galleryModal = document.getElementById('gallery-modal');
    if (galleryModal && !galleryModal.classList.contains('hidden')) {
        if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > deltaY) {
            if (deltaX < 0) nextGalleryImage();
            else prevGalleryImage();
        }
        return;
    }

    if (deltaX > 60 && deltaX > deltaY) {
        const drawers = ['quick-edit-drawer', 'voucher-drawer', 'cart-modal', 'info-drawer', 'intro-drawer', 'size-modal', 'search-modal'];
        for (let id of drawers) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                if (id === 'quick-edit-drawer' && typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer();
                if (id === 'voucher-drawer' && typeof closeVoucherDrawer === 'function') closeVoucherDrawer();
                if (id === 'cart-modal' && typeof closeCartModal === 'function') closeCartModal();
                if (id === 'info-drawer') closeInfoDrawer();
                if (id === 'intro-drawer') closeIntroDrawer();
                if (id === 'size-modal') closeSizeModal();
                if (id === 'search-modal') closeSearchModal();
                return;
            }
        }
    }
}, { passive: true });