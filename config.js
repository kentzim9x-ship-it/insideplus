function resolveAssetUrl(rawUrl, fallbackUrl = '') {
    let url = String(rawUrl || '').trim();
    if (!url) return fallbackUrl;

    // Nếu trên Sheet nhập dạng mảng JSON ["assets/..."] thì parse ra lấy phần tử đầu
    if (url.startsWith('[') && url.endsWith(']')) {
        try {
            const parsed = JSON.parse(url);
            if (Array.isArray(parsed) && parsed.length > 0) {
                url = String(parsed[0] || '').trim();
            }
        } catch (e) {
            url = url.replace(/^\[|\]$/g, '').trim();
        }
    }

    url = url.replace(/^["']|["']$/g, '').trim();
    if (!url) return fallbackUrl;

    // Giữ nguyên nếu là link http/https bên ngoài hoặc data URI
    if (/^(https?:\/\/|data:)/i.test(url)) return url;

    // Kiểm tra xem trang hiện tại có đang nằm trong thư mục con không
    const isSubFolder = /\/(INSIDE|SOCK|TSHIRT|PRODUCT|CHECKOUT)\//i.test(window.location.pathname);
    const prefix = isSubFolder ? '../' : './';

    // Xóa các dấu /, ./ hoặc ../ thừa ở đầu rồi ghép prefix chuẩn
    return prefix + url.replace(/^(\.\/|\.\.\/|\/)+/, '');
}

// --- 1. CẤU HÌNH KHO CỐ ĐỊNH & PHÍ VẬN CHUYỂN ---
const WAREHOUSE_CONFIG = {
    name: "Kho Tổng INSIDE+",
    province: "Thành phố Hà Nội", // Tỉnh/Thành đặt kho
    ward: "Xã Tiền Yên",      // Phường/Xã đặt kho (thay bằng phường/xã thực tế của kho bạn)
    address: "Số 9, ngách 35A/2 đường Yên Thái" // Địa chỉ chi tiết của kho
};

const SHIPPING_CONFIG = {
    defaultFee: 50000,            // Phí mặc định khi chưa chọn địa chỉ
    sameWardFee: 20000,           // Cùng Phường/Xã với kho
    innerCityFee: 30000,          // Cùng Tỉnh/Thành với kho (khác Phường/Xã)
    sameRegionFee: 50000,         // Các tỉnh lân cận / cùng miền Bắc
    interRegionFee: 70000,        // Liên miền (Miền Trung / Miền Nam)
    freeShippingThreshold: 499000,
    freeShippingMessage: "Bạn đã được miễn phí vận chuyển"
};

const NORTH_PROVINCES = [
    "hà nội", "hải phòng", "quảng ninh", "bắc ninh", "bắc giang", "hưng yên",
    "hải dương", "thái bình", "nam định", "ninh bình", "hà nam", "vĩnh phúc",
    "phú thọ", "thái nguyên", "bắc kạn", "cao bằng", "lạng sơn", "tuyên quang",
    "hà giang", "yên bái", "lào cai", "sơn la", "điện biên", "lai châu", "hòa bình"
];

function calculateShippingFee(customerProvince = '', customerWard = '') {
    const prov = String(customerProvince || '').trim().toLowerCase();
    const ward = String(customerWard || '').trim().toLowerCase();
    const warehouseProv = String(WAREHOUSE_CONFIG.province || '').trim().toLowerCase();
    const warehouseWard = String(WAREHOUSE_CONFIG.ward || '').trim().toLowerCase();

    // 1. Khách chưa chọn Tỉnh/Thành -> trả về phí mặc định
    if (!prov) {
        return SHIPPING_CONFIG.defaultFee;
    }

    // 2. Cùng Tỉnh/Thành với kho
    if (prov === warehouseProv || prov.includes('hà nội')) {
        if (ward && warehouseWard && ward === warehouseWard) {
            return SHIPPING_CONFIG.sameWardFee;
        }
        return SHIPPING_CONFIG.innerCityFee;
    }

    // 3. Khác tỉnh nhưng cùng miền Bắc
    const isSameRegion = NORTH_PROVINCES.some(p => prov.includes(p));
    if (isSameRegion) {
        return SHIPPING_CONFIG.sameRegionFee;
    }

    // 4. Liên miền (Trung / Nam)
    return SHIPPING_CONFIG.interRegionFee;
}

// Khai báo dữ liệu động cho Vouchers
let availableVouchers = [];
let currentVouchersETag = null;

// URL Apps Script dự phòng
const VOUCHERS_APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxECsm7sqwkmmxcyt1Arw553FCOvjBaj8oqJxL-k6DLMUjklgyG736xCcV8SwRQd3nw/exec?sheet=VOUCHERS";

// TỰ ĐỘNG KÍCH HOẠT NẠP VOUCHER NGAY KHI SCRIPT ĐƯỢC NẠP (GIÚP HIỂN THỊ POPUP SIÊU NHANH)
(function initFastVoucherBadge() {
    if (typeof loadVouchersData === 'function') {
        loadVouchersData();
    }
})();

function loadVouchersData() {
    const isSubFolder = /\/(INSIDE|SOCK|TSHIRT|PRODUCT|CHECKOUT)\//i.test(window.location.pathname);
    const vouchersJsonUrl = isSubFolder ? '../data/vouchers.json' : 'data/vouchers.json';

    return fetch(vouchersJsonUrl)
        .then(response => {
            if (!response.ok) throw new Error('Không tìm thấy vouchers.json, chuyển sang dùng Apps Script API');
            currentVouchersETag = response.headers.get('ETag') || response.headers.get('Last-Modified');
            return response.json();
        })
        .then(data => {
            processRawVouchersData(data);
            checkVouchersUpdatesSilently(vouchersJsonUrl);
            return availableVouchers;
        })
        .catch(() => {
            // FALLBACK: Tải trực tiếp từ Google Sheet API nếu chưa có JSON tĩnh
            return fetch(VOUCHERS_APPS_SCRIPT_URL)
                .then(res => res.json())
                .then(data => processRawVouchersData(data))
                .catch(err => console.error('Lỗi nạp Vouchers:', err));
        });
}

function processRawVouchersData(data) {
    if (!Array.isArray(data)) return [];

    // 1. Chỉ lọc lấy các Voucher có is_available = TRUE
    const activeVouchers = data.filter(item => {
        const avail = item.is_available ?? item.IS_AVAILABLE ?? true;
        return String(avail).trim().toUpperCase() === 'TRUE' || avail === true;
    });

    // 2. Chuẩn hóa dữ liệu (bổ sung isShipping)
    availableVouchers = activeVouchers.map(item => {
        const isBadge = item.is_badge ?? item.IS_BADGE ?? false;
        const hasBadge = String(isBadge).trim().toUpperCase() === 'TRUE' || isBadge === true;

        const isShippingRaw = item.is_shipping ?? item.IS_SHIPPING ?? false;
        const isShipping = String(isShippingRaw).trim().toUpperCase() === 'TRUE' || isShippingRaw === true;

        let rawUrlImg = item.url_img || item.URL_IMG || item.urlImg || item.image || '';
        const resolvedUrlImg = resolveAssetUrl(rawUrlImg, '');

        return {
            code: String(item.code || '').trim().toUpperCase(),
            title: String(item.title || item.code || ''),
            desc: String(item.desc || ''),
            minOrder: Number(String(item.minOrder || 0).replace(/[^0-9]/g, '')) || 0,
            discountType: String(item.discountType || 'fixed').trim().toLowerCase(),
            discountValue: Number(String(item.discountValue || 0).replace(/[^0-9]/g, '')) || 0,
            isBadge: hasBadge,
            isShipping: isShipping,
            urlImg: resolvedUrlImg
        };
    });

    // Kiểm tra lại tính hợp lệ của 2 voucher đang lưu trong localStorage
    if (activeOrderVoucher && !availableVouchers.some(v => v.code === activeOrderVoucher.code && !v.isShipping)) {
        activeOrderVoucher = null;
    }
    if (activeShippingVoucher && !availableVouchers.some(v => v.code === activeShippingVoucher.code && v.isShipping)) {
        activeShippingVoucher = null;
    }
    saveActiveVouchersToStorage();

    // Lọc badge voucher và luôn cập nhật cache mới nhất
    const firstBadge = availableVouchers.find(v => v.isBadge === true);
    if (firstBadge) {
        localStorage.setItem('inside_cached_badge_voucher', JSON.stringify(firstBadge));
        if (firstBadge.urlImg) {
            const imgPreload = new Image();
            imgPreload.src = firstBadge.urlImg;
        }
    } else {
        localStorage.removeItem('inside_cached_badge_voucher');
    }

    if (typeof renderVoucherList === 'function') renderVoucherList();
    if (typeof renderCartModalContent === 'function') renderCartModalContent();
    if (typeof renderCheckoutSummary === 'function') renderCheckoutSummary();
    if (typeof renderVoucherModalList === 'function') renderVoucherModalList();

    checkAndShowVoucherBadgeModal();

    return availableVouchers;
}

// Kiểm tra ngầm ETag cập nhật Voucher từ GitHub Actions
function checkVouchersUpdatesSilently(vouchersJsonUrl) {
    fetch(vouchersJsonUrl, { method: 'HEAD', cache: 'no-cache' })
        .then(response => {
            if (!response.ok) return;
            const newETag = response.headers.get('ETag') || response.headers.get('Last-Modified');
            if (newETag && currentVouchersETag && newETag !== currentVouchersETag) {
                currentVouchersETag = newETag;
                fetch(vouchersJsonUrl, { cache: 'no-cache' })
                    .then(res => res.json())
                    .then(newData => processRawVouchersData(newData));
            }
        })
        .catch(() => { });
}

// --- HIỂN THỊ VOUCHER BADGE POPUP (SIÊU NHANH - CÓ TÍCH HỢP CACHE & LIMIT 1) ---

function checkAndShowVoucherBadgeModal() {
    // 1. Kiểm tra session
    if (sessionStorage.getItem('voucher_badge_shown') === 'true') {
        return;
    }

    let badgeVoucher = null;

    // 2. Ưu tiên đọc từ Cache trước để hiển thị TỨC THÌ (Tốc độ < 0.05s)
    const cachedBadge = localStorage.getItem('inside_cached_badge_voucher');
    if (cachedBadge) {
        try {
            badgeVoucher = JSON.parse(cachedBadge);
        } catch (e) { }
    }

    // 3. Nếu chưa có cache, lọc từ mảng availableVouchers (LẤY TẤT CẢ IS_BADGE = TRUE, GIỚI HẠN LIMIT 1)
    if (!badgeVoucher && availableVouchers.length > 0) {
        const allBadgeVouchers = availableVouchers.filter(v => v.isBadge === true);
        if (allBadgeVouchers.length > 0) {
            badgeVoucher = allBadgeVouchers[0];
            localStorage.setItem('inside_cached_badge_voucher', JSON.stringify(badgeVoucher));
        }
    }

    if (!badgeVoucher) return;

    // Render & Mở Modal
    renderAndShowBadgeModalContent(badgeVoucher);
}

let cachedAllProductsMap = {}; // Lưu trữ toàn bộ sản phẩm từ các file JSON theo ID

async function ensureAllProductsLoaded() {
    if (Object.keys(cachedAllProductsMap).length > 0) return cachedAllProductsMap;

    const pathname = window.location.pathname.toLowerCase();
    const isInSubFolder = pathname.includes('/inside/') || pathname.includes('/sock/') ||
        pathname.includes('/tshirt/') || pathname.includes('/product/') ||
        pathname.includes('/checkout/');
    const prefix = isInSubFolder ? '../data/' : './data/';

    const jsonFiles = ['products_inside.json', 'products_sock.json', 'products_tshirt.json'];
    const colorsUrl = prefix + 'colors.json';

    try {
        // 1. Nạp bảng màu chuẩn để đồng bộ tên màu & mã hex
        let colorsDict = {};
        const colorRes = await fetch(colorsUrl);
        if (colorRes.ok) {
            const colorList = await colorRes.json();
            if (Array.isArray(colorList)) {
                colorList.forEach(row => {
                    const id = String(row.id || row.ID || '').trim().toLowerCase();
                    if (id) {
                        colorsDict[id] = {
                            name: String(row.name || row.NAME || 'Màu sắc').trim(),
                            hex: String(row.hex || row.HEX || '#cccccc').trim()
                        };
                    }
                });
            }
        }

        // 2. Nạp đồng thời 3 file JSON sản phẩm
        const results = await Promise.all(
            jsonFiles.map(file => fetch(prefix + file).then(r => r.ok ? r.json() : []).catch(() => []))
        );

        results.flat().forEach(item => {
            const pId = String(item.id || item.ID || '').trim();
            if (!pId) return;

            let rawColors = item.colorsJSON || item.colors || [];
            if (typeof rawColors === 'string') {
                try { rawColors = JSON.parse(rawColors); } catch (e) { rawColors = []; }
            }

            const normalizedColors = rawColors.map(c => {
                const cId = String(c.id || '').trim().toLowerCase();
                const mapped = colorsDict[cId] || {};
                return {
                    ...c,
                    id: cId,
                    name: mapped.name || c.name || 'Màu sắc',
                    hex: mapped.hex || c.hex || '#cccccc',
                    images: (c.images || []).map(img => resolveAssetUrl(String(img).replace(/^["']|["']$/g, '').trim()))
                };
            });

            cachedAllProductsMap[pId] = {
                ...item,
                id: pId,
                price: Number(String(item.price || 0).replace(/[^0-9]/g, '')) || 0,
                originalPrice: Number(String(item.originalPrice || item.originalprice || 0).replace(/[^0-9]/g, '')) || 0,
                colors: normalizedColors
            };
        });
    } catch (err) {
        console.error('Lỗi nạp dữ liệu sản phẩm cho Quick Edit:', err);
    }

    return cachedAllProductsMap;
}

function renderAndShowBadgeModalContent(badgeVoucher) {
    const fallbackBanner = 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&q=80&w=1000';
    const bgImage = resolveAssetUrl(badgeVoucher.urlImg, fallbackBanner);

    let modal = document.getElementById('voucher-badge-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'voucher-badge-modal';
        modal.className = "fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm transition-all duration-300 opacity-0 hidden";
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div onclick="event.stopPropagation()" class="relative w-full max-w-lg sm:max-w-3xl bg-[#e2e2e2] text-[#111111] shadow-2xl rounded-none transform transition-all duration-300 scale-95 font-['Montserrat'] overflow-hidden border border-slate-300">
            
            <button onclick="closeVoucherBadgeModal()" class="absolute top-0.5 right-1 sm:top-2 sm:right-4 text-slate-400 hover:text-black font-light text-2xl sm:text-3xl leading-none cursor-pointer z-30 transition" title="Đóng (ESC)">&times;</button>

            <div class="grid grid-cols-12 min-h-[260px] sm:min-h-[380px]">
                
                <!-- BÊN TRÁI: KHỐI CHỨA ẢNH & STORE NAME -->
                <div class="col-span-5 sm:col-span-6 relative bg-[#e2e2e2] overflow-hidden">
                    
                    <div class="absolute inset-0 z-10 w-full h-full" style="clip-path: polygon(0 0, 82% 0, 100% 50%, 82% 100%, 0 100%);">
                        <img src="${bgImage}" onerror="this.onerror=null; this.src='${fallbackBanner}';" class="w-full h-full object-cover object-top">
                    </div>

                    <div class="absolute left-0 top-1/3 bottom-1/3 w-8 sm:w-9 bg-[#111111] text-white flex items-center justify-center z-20 shadow-md">
                        <span class="text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] -rotate-90 whitespace-nowrap">
                            INSIDE+
                        </span>
                    </div>

                </div>

                <!-- BÊN PHẢI: CÁC THÔNG TIN VOUCHER & NÚT THAO TÁC -->
                <div class="col-span-7 sm:col-span-6 p-3.5 sm:p-8 flex flex-col justify-between text-right relative z-20 bg-[#e2e2e2]">
                    
                    <!-- Phần 1: Thời hạn & Mô tả -->
                    <div class="space-y-1 pt-0.5">
                        <span class="text-[8px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-500 block font-mono">
                            VALID FOR YOUR SESSION
                        </span>
                        <p class="text-[10px] text-sm sm:text-base text-slate-600 font-medium leading-tight sm:leading-relaxed line-clamp-2">
                            ${badgeVoucher.desc || 'On this day special offer for our premium members only.'}
                        </p>
                    </div>

                    <!-- Phần 2: Tag đen + Giá trị Voucher cỡ lớn (Ép nằm 1 hàng ngang) -->
                    <div class="my-2 sm:my-4 space-y-1">
                        <div class="inline-block bg-[#111111] text-white text-[10px] text-sm sm:text-base font-black uppercase tracking-widest px-2 py-0.5 sm:px-3 sm:py-1">
                            EXTRA DISCOUNT
                        </div>
                        
                        <!-- GIẢM 10%: whitespace-nowrap đảm bảo tuyệt đối trên 1 hàng -->
                        <h2 class="text-xl sm:text-3xl font-black uppercase tracking-tighter text-[#111111] leading-none py-0.5 whitespace-nowrap">
                            ${badgeVoucher.title}
                        </h2>

                        <!-- Mã Voucher hiển thị dạng Box Code -->
                        <div class="pt-1 sm:pt-2 flex items-center justify-end gap-1.5 sm:gap-2 text-sm sm:text-base font-mono font-bold text-slate-700">
                            <span class="text-xs sm:text-base text-slate-400 uppercase font-sans font-normal">CODE:</span>
                            <span class="bg-white border border-slate-300 px-2 py-0.5 sm:px-3 sm:py-1 tracking-wider text-[#111111] text-[10px] text-sm sm:text-base shadow-2xs">${badgeVoucher.code}</span>
                        </div>
                    </div>

                    <!-- Phần 3: Chân Voucher - Nút Bỏ qua & ÁP DỤNG NGAY cùng trên 1 HÀNG NGANG -->
                    <div class="pt-2 sm:pt-3 border-t border-slate-300/80 flex items-center justify-between gap-1.5">
                        <!-- Nút Bỏ qua dạng text mờ bên trái -->
                        <button onclick="closeVoucherBadgeModal()" class="text-[9px] text-xs sm:text-base font-medium text-slate-400 hover:text-slate-800 transition cursor-pointer whitespace-nowrap">
                            Bỏ qua
                        </button>

                        <!-- Nút Sao chép & Mua sắm dạng Text Link đậm bên phải -->
                        <button onclick="copyAndApplyBadgeVoucher('${badgeVoucher.code}')" id="btn-copy-badge-code" class="text-[9px] text-xs sm:text-base font-bold uppercase tracking-wider text-[#111111] hover:underline underline-offset-4 flex items-center gap-1 cursor-pointer transition whitespace-nowrap">
                            <span>ÁP DỤNG NGAY</span>
                            <i data-lucide="arrow-right" class="w-3 h-3 sm:w-4 sm:h-4 shrink-0"></i>
                        </button>
                    </div>

                </div>

            </div>

        </div>
    `;

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons({ root: modal });

    requestAnimationFrame(() => {
        modal.classList.remove('opacity-0');
        const content = modal.firstElementChild;
        if (content) {
            content.classList.remove('scale-95');
            content.classList.add('scale-100');
        }
    });

    modal.onclick = closeVoucherBadgeModal;
    sessionStorage.setItem('voucher_badge_shown', 'true');
}

function closeVoucherBadgeModal() {
    const modal = document.getElementById('voucher-badge-modal');
    if (!modal || modal.classList.contains('hidden')) return;

    modal.classList.add('opacity-0');
    const content = modal.firstElementChild;
    if (content) {
        content.classList.remove('scale-100');
        content.classList.add('scale-95');
    }

    setTimeout(() => {
        modal.classList.add('hidden');
    }, 300);
}

function copyAndApplyBadgeVoucher(code) {
    navigator.clipboard.writeText(code).then(() => {
        const btn = document.getElementById('btn-copy-badge-code');

        // Gọi selectVoucher với cờ silent = true để tự xử lý thông báo và luồng UI
        const result = typeof selectVoucher === 'function' ? selectVoucher(code, true) : null;

        if (result && result.status === 'applied') {
            if (btn) {
                btn.innerHTML = '<span>ĐÃ ÁP DỤNG ✓</span>';
                btn.className = 'text-sm sm:text-base font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1 cursor-pointer transition';
            }

            // Đóng modal voucher và mở thẳng giỏ hàng (không hiện showCartToast)
            setTimeout(() => {
                closeVoucherBadgeModal();
                if (typeof openCartModal === 'function') {
                    openCartModal();
                }
            }, 350);

        } else if (result && result.status === 'insufficient') {
            if (btn) {
                btn.innerHTML = '<span>ĐÃ SAO CHÉP ✓</span>';
                btn.className = 'text-sm sm:text-base font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1 cursor-pointer transition';
            }

            // Gộp cả 2 thông báo (sao chép + chưa đủ điều kiện) làm 1 showCartToast duy nhất
            setTimeout(() => {
                closeVoucherBadgeModal();
                if (typeof showCartToast === 'function') {
                    showCartToast(`Đơn hàng cần mua thêm ${result.missing}đ (tối thiểu ${result.minOrder}đ) để áp dụng. Đã sao chép mã ${code} !`);
                }
            }, 350);
        }
    });
}

// --- 2. TRẠNG THÁI TOÀN CỤC GIỎ HÀNG & VOUCHER ---
let cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
let cartSavedScrollPositionY = 0;
let editingCartItemIndex = null;
let quickEditSelectedSize = null;
let quickEditColorIdx = 0;
let isSubtotalExpanded = false;

// Trạng thái Form Thêm Nhanh Vào Giỏ (Quick Add Modal)
let quickAddToCartProduct = null;
let quickAddToCartColorIdx = 0;
let quickAddToCartSize = null;

let activeOrderVoucher = JSON.parse(localStorage.getItem('inside_active_order_voucher') || 'null');
let activeShippingVoucher = JSON.parse(localStorage.getItem('inside_active_shipping_voucher') || 'null');
let isManualShippingVoucher = sessionStorage.getItem('inside_manual_ship_voucher') === 'true';

function saveActiveVouchersToStorage() {
    if (activeOrderVoucher) {
        localStorage.setItem('inside_active_order_voucher', JSON.stringify(activeOrderVoucher));
    } else {
        localStorage.removeItem('inside_active_order_voucher');
    }

    if (activeShippingVoucher) {
        localStorage.setItem('inside_active_shipping_voucher', JSON.stringify(activeShippingVoucher));
    } else {
        localStorage.removeItem('inside_active_shipping_voucher');
    }
}

// Hàm tự động tìm và áp dụng Voucher vận chuyển có giá trị giảm cao nhất
function syncBestShippingVoucher(currentSubtotal, forceAuto = false) {
    if (!availableVouchers || availableVouchers.length === 0) return activeShippingVoucher;

    const eligibleShipVouchers = availableVouchers
        .filter(v => v.isShipping && currentSubtotal >= v.minOrder)
        .sort((a, b) => b.discountValue - a.discountValue); // Sắp xếp giá trị giảm cao nhất lên đầu (VD: 50k > 30k)

    const bestVoucher = eligibleShipVouchers[0] || null;

    // Nếu không có mã vận chuyển nào đủ điều kiện -> hủy mã hiện tại
    if (!bestVoucher) {
        if (activeShippingVoucher) {
            activeShippingVoucher = null;
            isManualShippingVoucher = false;
            sessionStorage.removeItem('inside_manual_ship_voucher');
            saveActiveVouchersToStorage();
        }
        return null;
    }

    // Nếu khách đã chủ động chọn/bỏ chọn mã ship trước đó và giỏ hàng không thay đổi -> giữ nguyên lựa chọn của khách
    if (!forceAuto && isManualShippingVoucher) {
        if (activeShippingVoucher && currentSubtotal >= activeShippingVoucher.minOrder) {
            return activeShippingVoucher;
        }
        if (!activeShippingVoucher) {
            return null;
        }
    }

    // Tự động áp dụng mã vận chuyển có giá trị giảm cao nhất
    if (!activeShippingVoucher || activeShippingVoucher.code !== bestVoucher.code) {
        activeShippingVoucher = bestVoucher;
        isManualShippingVoucher = false;
        sessionStorage.removeItem('inside_manual_ship_voucher');
        saveActiveVouchersToStorage();
    }

    return activeShippingVoucher;
}

// --- 3. HÀM HỖ TRỢ ĐỊNH DẠNG MÃ SP & MÀU SẮC (DÙNG CHUNG) ---
function formatProductCode(productId, category) {
    if (!productId) return '';
    return String(productId).trim().toUpperCase();
}

function formatColorCode(colorIdx, category) {
    const cat = (category || 'inside').toLowerCase();
    let prefix = 'CI';
    if (cat === 'sock') prefix = 'CS';
    if (cat === 'tshirt') prefix = 'CT';

    const num = (typeof colorIdx === 'number' ? colorIdx : 0) + 1;
    return prefix + String(num).padStart(2, '0');
}

function formatCategoryTag(category, productId) {
    let cat = String(category || '').trim().toUpperCase();

    // Fallback nhận diện qua tiền tố mã sản phẩm nếu thiếu trường category
    if (!cat && productId) {
        const prefix = String(productId).trim().toUpperCase();
        if (prefix.startsWith('SSK') || prefix.startsWith('SCK')) cat = 'SOCK';
        else if (prefix.startsWith('TSH') || prefix.startsWith('TS')) cat = 'T-SHIRT';
        else cat = 'INSIDE';
    }

    if (cat === 'TSHIRT' || cat === 'T-SHIRT') return 'T-SHIRT';
    if (cat === 'SOCK') return 'SOCK';
    return cat || 'INSIDE';
}

// --- 4. HÀM HIỂN THỊ THÔNG BÁO (TOAST NOTIFICATION) ---
function showCartToast(message) {
    const existingToast = document.getElementById('cart-toast-msg');
    if (existingToast) existingToast.remove();

    const cartModal = document.getElementById('cart-modal');
    const isCartOpen = cartModal && !cartModal.classList.contains('hidden');

    const checkoutVoucherModal = document.getElementById('voucher-modal');
    const isCheckoutVoucherOpen = checkoutVoucherModal && !checkoutVoucherModal.classList.contains('hidden');

    const voucherDrawer = document.getElementById('voucher-drawer');
    const isVoucherDrawerOpen = voucherDrawer && !voucherDrawer.classList.contains('hidden');

    let topOffset = 0;
    let zIndexClass = 'z-[55]';

    if (isCartOpen || isVoucherDrawerOpen) {
        // Khi đang mở ngăn kéo Giỏ hàng hoặc ngăn kéo Voucher trên trang chủ/sản phẩm
        const activeHeader = isVoucherDrawerOpen
            ? document.querySelector('#voucher-panel > div:first-child')
            : document.querySelector('#cart-panel > div:first-child');
        topOffset = activeHeader ? activeHeader.offsetHeight : 68;
        zIndexClass = 'z-[200]';
    } else {
        // Khi ở trang chính hoặc trang Checkout (kể cả khi đang mở popup Voucher giữa màn hình)
        const promoBar = document.getElementById('promo-marquee-bar');
        const mainHeader = document.getElementById('main-header') || document.querySelector('header');

        const promoHeight = (promoBar && !promoBar.classList.contains('hidden')) ? promoBar.offsetHeight : 0;
        const headerHeight = mainHeader ? mainHeader.offsetHeight : 96;
        topOffset = promoHeight + headerHeight;

        // Cao hơn z-[999] của voucher-modal ở trang checkout để không bị lớp nền tối làm mờ
        zIndexClass = isCheckoutVoucherOpen ? 'z-[10000]' : 'z-[100]';
    }

    const toast = document.createElement('div');
    toast.id = 'cart-toast-msg';
    // Bỏ sm:w-auto và sm:max-w-md để gán chiều rộng đồng bộ với #cart-panel trên PC
    toast.className = `fixed left-0 right-0 w-full sm:left-auto sm:right-0 ${zIndexClass} bg-[#1d3b8a] text-white px-4 py-3 shadow-2xl flex items-center gap-3 text-sm sm:text-base animate-slide-in-right rounded-none`;
    toast.style.top = `${topOffset}px`;

    // Đồng bộ độ rộng trên giao diện PC (>= 640px) bằng với form giỏ hàng (#cart-panel)
    if (window.innerWidth >= 640) {
        const cartPanel = document.getElementById('cart-panel');
        let desktopCartWidth = 560; // Giá trị mặc định dự phòng (khớp unifyVoucherFormUI)

        if (cartPanel) {
            const rectWidth = cartPanel.getBoundingClientRect().width;
            if (rectWidth > 0) {
                desktopCartWidth = Math.round(rectWidth);
            } else if (cartPanel.style.width) {
                desktopCartWidth = parseInt(cartPanel.style.width, 10) || 560;
            }
        }

        toast.style.width = `${desktopCartWidth}px`;
        toast.style.maxWidth = '100vw';
    }

    toast.innerHTML = `
        <i data-lucide="info" class="w-4 h-4 shrink-0 text-blue-200"></i>
        <span class="flex-1 font-medium leading-tight">${message}</span>
        <button onclick="this.parentElement.remove()" class="text-white/80 hover:text-white font-bold text-base px-1 leading-none cursor-pointer">&times;</button>
    `;

    document.body.appendChild(toast);
    if (window.lucide) lucide.createIcons({ root: toast });
    setTimeout(() => {
        if (toast && toast.parentElement) toast.remove();
    }, 4500);
}

// --- 5. QUẢN LÝ GIỎ HÀNG & VOUCHER ---
function updateCartBadge() {
    const totalCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
    const desktopBadges = document.querySelectorAll('#cart-badge-desktop');
    const mobileBadges = document.querySelectorAll('#cart-badge-mobile');
    const drawerBadges = document.querySelectorAll('.mobile-drawer-cart-badge');
    const modalBadges = document.querySelectorAll('#cart-modal-title-badge');

    [...desktopBadges, ...mobileBadges, ...drawerBadges, ...modalBadges].forEach(badge => {
        if (!badge) return;
        if (totalCount > 0) {
            badge.innerText = totalCount;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    });

    localStorage.setItem('inside_cart', JSON.stringify(cartItems));
    saveActiveVouchersToStorage();
}

function openCartModal() {
    renderCartModalContent();
    const modal = document.getElementById('cart-modal');
    if (modal) {
        cartSavedScrollPositionY = window.scrollY;
        modal.classList.remove('hidden');
        document.body.classList.add('drawer-open');
        document.body.style.top = `-${cartSavedScrollPositionY}px`;

        setTimeout(() => {
            const overlay = document.getElementById('cart-overlay');
            const panel = document.getElementById('cart-panel');
            if (overlay) overlay.classList.remove('opacity-0');
            if (panel) panel.classList.remove('translate-x-full');
        }, 10);
    }
}

function closeCartModal() {
    const overlay = document.getElementById('cart-overlay');
    const panel = document.getElementById('cart-panel');
    const modal = document.getElementById('cart-modal');
    if (overlay && panel && modal) {
        overlay.classList.add('opacity-0');
        panel.classList.add('translate-x-full');
        setTimeout(() => {
            modal.classList.add('hidden');
            document.body.classList.remove('drawer-open');
            document.body.style.top = '';
            window.scrollTo(0, cartSavedScrollPositionY);
        }, 300);
    }
}

function clearAllCartItems() {
    if (cartItems.length === 0) return;

    // Tạo Modal xác nhận tùy chỉnh
    let modal = document.getElementById('confirm-clear-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'confirm-clear-modal';
        modal.className = 'fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs transition-opacity duration-200 opacity-0 hidden';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div onclick="event.stopPropagation()" class="bg-white w-full max-w-sm border border-slate-200 shadow-2xl p-6 sm:p-8 text-center transform transition-all duration-200 scale-95">
            <!-- LOGO INSIDE+ ĐỒNG BỘ MÀU SẮC MENU -->
            <div class="mb-4 font-tech">
                <span class="inline-flex items-center font-black text-2xl tracking-tighter uppercase">
                    <span class="text-slate-900">INSIDE</span>
                    <span class="text-blue-500 font-black relative -top-2 left-1 inline-block">+</span>
                </span>
            </div>
            
            <h3 class="font-tech text-sm font-extrabold uppercase tracking-widest text-slate-900 mb-2">Xác nhận xóa giỏ hàng</h3>
            <p class="text-sm sm:text-base text-slate-500 font-medium leading-relaxed mb-6">Bạn có chắc chắn muốn xóa tất cả sản phẩm khỏi giỏ hàng không?</p>
            
            <div class="grid grid-cols-2 gap-3 font-tech">
                <button onclick="closeConfirmClearModal()" class="w-full py-3 bg-white border border-slate-300 text-slate-700 font-bold text-sm sm:text-base uppercase tracking-wider hover:border-slate-900 hover:text-slate-900 transition cursor-pointer">
                    HỦY BỎ
                </button>
                <button onclick="executeClearCart()" class="w-full py-3 bg-slate-950 text-white font-bold text-sm sm:text-base uppercase tracking-wider hover:bg-black transition cursor-pointer">
                    XÓA TẤT CẢ
                </button>
            </div>
        </div>
    `;

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons({ root: modal });

    requestAnimationFrame(() => {
        modal.classList.remove('opacity-0');
        const content = modal.firstElementChild;
        if (content) {
            content.classList.remove('scale-95');
            content.classList.add('scale-100');
        }
    });

    modal.onclick = closeConfirmClearModal;
}

function closeConfirmClearModal() {
    const modal = document.getElementById('confirm-clear-modal');
    if (!modal || modal.classList.contains('hidden')) return;

    modal.classList.add('opacity-0');
    const content = modal.firstElementChild;
    if (content) {
        content.classList.remove('scale-100');
        content.classList.add('scale-95');
    }

    setTimeout(() => {
        modal.classList.add('hidden');
    }, 200);
}

function executeClearCart() {
    closeConfirmClearModal();
    cartItems = [];
    activeOrderVoucher = null;
    activeShippingVoucher = null;
    isManualShippingVoucher = false;
    sessionStorage.removeItem('inside_manual_ship_voucher');
    saveActiveVouchersToStorage();
    updateCartBadge();
    renderCartModalContent();
    showCartToast("Đã xóa toàn bộ sản phẩm khỏi giỏ hàng");
}

function toggleSubtotalDetails() {
    isSubtotalExpanded = !isSubtotalExpanded;
    renderCartModalContent();
}

function renderCartModalContent() {
    const container = document.getElementById('cart-content-body');
    const freeShipBanner = document.getElementById('free-ship-banner');
    const freeShipText = document.getElementById('free-ship-text');
    const subtotalEl = document.getElementById('summary-subtotal');
    const voucherDiscountRow = document.getElementById('voucher-discount-row');
    const voucherLabel = document.getElementById('selected-voucher-label');
    const clearAllBtn = document.getElementById('btn-clear-all-cart');

    const cartPanel = document.getElementById('cart-panel');

    if (cartPanel) {
        const oldFooters = cartPanel.querySelectorAll('.border-t:not(#cart-modal-footer)');
        oldFooters.forEach(el => {
            if (!el.contains(container) && !el.contains(freeShipBanner)) {
                el.classList.add('hidden');
            }
        });
    }

    let cartFooter = document.getElementById('cart-modal-footer');

    if (!cartFooter && cartPanel) {
        cartFooter = document.createElement('div');
        cartFooter.id = 'cart-modal-footer';
        cartPanel.appendChild(cartFooter);
    }

    if (!container) return;

    if (clearAllBtn) {
        if (cartItems.length > 0) clearAllBtn.classList.remove('hidden');
        else clearAllBtn.classList.add('hidden');
    }

    // 1. GIỎ HÀNG TRỐNG
    if (cartItems.length === 0) {
        container.className = "flex-1 overflow-y-auto bg-white flex flex-col items-center justify-center";
        container.innerHTML = `
            <div class="flex flex-col items-center justify-center py-12 px-4 text-center my-auto">
                <div class="relative mb-5">
                    <svg class="w-32 h-32 text-slate-600 stroke-[1]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                    </svg>
                    <span class="price absolute top-0 right-0 bg-[#222222] text-white text-base font-bold w-7 h-7 rounded-full flex items-center justify-center">0</span>
                </div>
                <h3 class="text-xl font-bold text-slate-900 mb-1">Giỏ hàng trống</h3>
                <p class="text-sm sm:text-xl text-slate-400 font-medium">Không có sản phẩm nào trong giỏ hàng</p>
            </div>
        `;

        if (freeShipBanner) freeShipBanner.classList.add('hidden');
        if (voucherDiscountRow) voucherDiscountRow.classList.add('hidden');

        if (cartFooter) {
            cartFooter.innerHTML = `
                <div class="p-4 sm:p-6 border-t border-slate-100 bg-white">
                    <button onclick="closeCartModal()" class="font-tech w-full bg-[#222222] text-white py-3.5 font-bold text-md sm:text-xl uppercase tracking-wider hover:bg-black transition cursor-pointer text-center block">
                        Bắt đầu mua sắm
                    </button>
                   <!-- <p class="text-center text-[11px] text-slate-500 font-medium mt-3">
                        Khi cần trợ giúp vui lòng gọi <a href="tel:18001100" class="font-bold text-slate-900 underline">1800 1100</a> (Miễn phí) 
                    </p> -->
                </div>
            `;
        }

        updateCartBadge();
        return;
    }

    // 2. CÓ SẢN PHẨM TRONG GIỎ
    container.className = "flex-1 overflow-y-auto bg-[#f8f9fa]";

    let originalSubtotal = 0;
    let directDiscount = 0;
    let hasStockError = false;

    container.innerHTML = cartItems.map((item, idx) => {
        const liveProduct = typeof findProductAnywhere === 'function' ? findProductAnywhere(item.productId) : null;
        const actualPrice = liveProduct ? Number(liveProduct.price) : Number(item.price);
        const actualOrigPrice = liveProduct ? Number(liveProduct.originalPrice || 0) : Number(item.originalPrice || 0);

        const hasDiscount = actualOrigPrice > actualPrice;
        const itemOrigPrice = hasDiscount ? actualOrigPrice : actualPrice;

        originalSubtotal += itemOrigPrice * item.quantity;
        directDiscount += (itemOrigPrice - actualPrice) * item.quantity;

        const codePrefix = formatProductCode(item.productId, item.category);
        const origPriceFormatted = (itemOrigPrice * item.quantity).toLocaleString('vi-VN');
        const discountPercent = hasDiscount ? Math.round((1 - actualPrice / actualOrigPrice) * 100) : 0;

        const categoryTag = formatCategoryTag(
            (liveProduct && liveProduct.category) || item.category,
            item.productId
        );

        const stockCheck = checkProductStock(item.productId, item.colorName, item.size, item.quantity);
        const isItemOutOfStock = stockCheck.isOutOfStock || stockCheck.maxStock === 0;
        let stockWarningHtml = '';
        let imageStockOverlayHtml = '';

        // 1. Dải thông báo mờ trên ảnh (Architectural Floating Strip)
        if (isItemOutOfStock) {
            imageStockOverlayHtml = `
                <div class="font-tech absolute bottom-1.5 inset-x-1.5 bg-white/90 backdrop-blur-md border border-red-200/80 py-1 px-2 flex items-center justify-center gap-1.5 pointer-events-none select-none">
                    <span class="w-1.5 h-1.5 bg-red-600 shrink-0"></span>
                    <span class="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.14em] text-red-600 leading-none">Hết hàng</span>
                </div>
            `;
        } else if (stockCheck.maxStock < 20) {
            imageStockOverlayHtml = `
                <div class="font-tech absolute bottom-0.5 sm:bottom-1.5 inset-x-1.5 bg-white/85 backdrop-blur-md border border-slate-200/80 py-1 px-2 flex items-center justify-center gap-1.5 pointer-events-none select-none">
                    <span class="w-1.5 h-1.5 bg-amber-500 animate-pulse shrink-0"></span>
                    <span class="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.14em] text-slate-900 leading-none">Sắp hết hàng</span>
                </div>
            `;
        }

        // 2. Bật cờ hasStockError để tự động disable nút Thanh toán nếu HẾT HÀNG hoặc VƯỢT TỒN KHO
        if (isItemOutOfStock) {
            hasStockError = true;
            stockWarningHtml = `<p class="text-red-600 font-bold text-xs sm:text-sm pt-1.5">* Sản phẩm hiện đã hết hàng, vui lòng xóa hoặc đổi size khác</p>`;
        } else if (!stockCheck.valid || item.quantity > stockCheck.maxStock) {
            hasStockError = true;
            stockWarningHtml = `<p class="text-red-600 font-bold text-xs sm:text-sm pt-1.5">* Vượt quá số lượng tồn kho (Còn lại: ${stockCheck.maxStock})</p>`;
        }

        return `<div class="flex gap-4 py-5 px-4 border-b border-slate-100 bg-white items-stretch relative group w-full">
            <!-- Khung ảnh sản phẩm + dải cảnh báo mờ ở mép dưới -->
            <div class="relative w-32 h-32 sm:w-40 sm:h-40 bg-slate-100 shrink-0 overflow-hidden cursor-pointer"
                 onclick="openProductDrawerFromCart('${item.productId}', '${item.colorName}', '${item.category}')">
                <img src="${resolveAssetUrl(item.image)}" class="w-full h-full object-cover ${stockCheck.isOutOfStock || stockCheck.maxStock === 0 ? 'opacity-60' : ''}">
                ${imageStockOverlayHtml}
            </div>
            
            <!-- Cột nội dung bên phải: dùng flex-col justify-between để tự động căn đáy ngang bằng ảnh -->
            <div class="flex-1 min-w-0 flex flex-col justify-between">
                
                <!-- PHẦN TRÊN: Tag danh mục + Nút 3 chấm + Tên + Màu/Size -->
                <div>
                    <div class="flex items-start justify-between gap-2 mb-1.5">
                        <span class="font-tech inline-block bg-[#eeeeee] text-[#222222] text-[11px] font-medium uppercase tracking-wider px-2 py-1 rounded-[2px]">
                            ${categoryTag}
                        </span>

                        <!-- Nút tùy chọn 3 chấm nằm sát mép phải -->
                        <div class="relative -mr-1">
                            <button onclick="toggleItemMenu(${idx})" class="p-1 text-slate-400 hover:text-black focus:outline-none cursor-pointer">
                                <i data-lucide="more-vertical" class="w-4 sm:w-5 h-4 sm:h-5"></i>
                            </button>
                            <div id="item-menu-${idx}" class="absolute right-0 top-7 w-48 bg-white border border-slate-200 shadow-xl hidden z-20 py-1 text-sm sm:text-base">
                                <button onclick="openQuickEdit(${idx})" class="w-full text-left px-3 py-2 text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer">
                                    <i data-lucide="diagram-sankey" class="w-3.5 h-3.5"></i> Sửa màu sắc, size
                                </button>
                                <button onclick="removeCartItem(${idx})" class="w-full text-left px-3 py-2 text-red-600 hover:bg-slate-50 flex items-center gap-2 cursor-pointer">
                                    <i data-lucide="mop-sparkles" class="w-3.5 h-3.5"></i> Xóa sản phẩm
                                </button>
                            </div>
                        </div>
                    </div>

                    <h4 class="font-semibold text-sm sm:text-lg text-slate-900 cursor-pointer hover:underline truncate leading-snug" onclick="openProductDrawerFromCart('${item.productId}', '${item.colorName}', '${item.category}')">${item.name}</h4>
                    <p class="text-xs sm:text-sm text-slate-500 font-normal mt-1">${item.colorName} - <span class="font-tech">${codePrefix}</span> &nbsp;|&nbsp; Size: ${item.size}</p>
                </div>
                
                <!-- PHẦN DƯỚI (CĂN ĐÁY VỚI ẢNH): Cụm giá bên trái + Nút - 1 + căn phải thẳng hàng nút 3 chấm -->
                <div class="pt-3">
                    <div class="flex items-end justify-between gap-2">
                        <div>
                            ${hasDiscount ? `
                            <div class="flex items-center gap-2 mb-1">
                                <span class="price text-sm sm:text-base text-[#777777] line-through font-medium">${origPriceFormatted} đ</span>
                                <span class="font-tech bg-[#eeeeee] text-[#666666] text-[11px] sm:text-xs font-semibold px-1.5 py-0.5 rounded-[2px]">-${discountPercent}%</span>
                            </div>
                            ` : ''}
                            <span class="price text-base sm:text-lg font-medium text-[#111111] block leading-none">${(actualPrice * item.quantity).toLocaleString('vi-VN')} đ</span>
                        </div>
                        
                        <div class="flex items-center border border-slate-200 text-sm sm:text-base shrink-0">
                            <button onclick="updateCartItemQty(${idx}, -1)" class="px-2 sm:px-3 py-1 text-slate-500 hover:bg-slate-100 font-bold cursor-pointer">-</button>
                            <span class="price px-3 py-1 text-slate-900 font-bold bg-white">${item.quantity}</span>
                            <button onclick="updateCartItemQty(${idx}, 1)" class="px-2 sm:px-3 py-1 text-slate-500 hover:bg-slate-100 font-bold cursor-pointer">+</button>
                        </div>
                    </div>
                    ${stockWarningHtml}
                </div>

            </div>
        </div>`;
    }).join('');

    const currentPriceTotal = originalSubtotal - directDiscount;

    // Tự động đồng bộ mã vận chuyển cao nhất theo giá trị đơn hiện tại
    syncBestShippingVoucher(currentPriceTotal, false);

    // Kiểm tra voucher đơn hàng
    let orderDiscount = 0;
    let orderVoucherTitleText = '';
    if (activeOrderVoucher) {
        if (currentPriceTotal >= activeOrderVoucher.minOrder) {
            orderDiscount = activeOrderVoucher.discountType === 'percent'
                ? Math.round((currentPriceTotal * activeOrderVoucher.discountValue) / 100)
                : activeOrderVoucher.discountValue;

            orderVoucherTitleText = activeOrderVoucher.title
                ? `${activeOrderVoucher.title} (${activeOrderVoucher.code})`
                : activeOrderVoucher.code;
        } else {
            activeOrderVoucher = null;
            saveActiveVouchersToStorage();
        }
    }

    const finalTotal = Math.max(0, currentPriceTotal - orderDiscount);
    if (subtotalEl) subtotalEl.innerText = originalSubtotal.toLocaleString('vi-VN') + ' đ';

    // Banner gợi ý nhận mã giảm giá vận chuyển ở đầu ngăn kéo giỏ hàng
    const allShipVouchers = availableVouchers.filter(v => v.isShipping).sort((a, b) => a.minOrder - b.minOrder);
    const nextShipVoucher = allShipVouchers.find(v => currentPriceTotal < v.minOrder);

    if (freeShipBanner && freeShipText && allShipVouchers.length > 0) {
        freeShipBanner.classList.remove('hidden');
        if (activeShippingVoucher) {
            freeShipBanner.className = "py-3.5 px-4 bg-[#dce3f6] text-[#2c3e6b] text-center w-full transition-all duration-200 cursor-pointer";
            freeShipBanner.onclick = () => openVoucherDrawer();
            freeShipText.innerHTML = `<div class="text-xs sm:text-lg font-medium tracking-wide">Đã tự động áp dụng mã <span class="font-medium uppercase">${activeShippingVoucher.code}</span> (${activeShippingVoucher.title})</div>`;
        } else if (nextShipVoucher) {
            const needed = nextShipVoucher.minOrder - currentPriceTotal;
            freeShipBanner.className = "py-3.5 px-4 bg-slate-100 text-slate-700 text-center w-full transition-all duration-200";
            freeShipBanner.onclick = null;
            freeShipText.innerHTML = `<div class="text-xs sm:text-lg font-medium">Mua thêm <span class="font-medium text-slate-900">${needed.toLocaleString('vi-VN')} đ</span> để nhận <span class="text-blue-600 font-medium">Mã Vận Chuyển ${nextShipVoucher.title}</span></div>`;
        }
    } else if (freeShipBanner) {
        freeShipBanner.classList.add('hidden');
    }

    const checkoutBtnClass = !hasStockError
        ? "bg-[#222222] text-white hover:bg-black cursor-pointer font-bold"
        : "bg-[#cccccc] text-white cursor-not-allowed font-bold";

    if (cartFooter) {
        const arrowLucideIcon = isSubtotalExpanded ? 'chevron-up' : 'chevron-down';
        const hasAnyVoucher = Boolean(activeShippingVoucher || activeOrderVoucher);

        let expandedHtml = '';
        if (isSubtotalExpanded) {
            expandedHtml = `
                <div class="space-y-2 pt-2 border-t border-slate-100 text-[13px] sm:text-base">
                    <div class="flex justify-between items-center text-slate-600 font-normal">
                        <span>Giá trị đơn hàng</span>
                        <span class="price text-slate-900 font-medium">${originalSubtotal.toLocaleString('vi-VN')} đ</span>
                    </div>
                    <div class="flex justify-between items-center text-slate-600 font-normal">
                        <span>Giảm giá trực tiếp</span>
                        <span class="price text-red-500 font-medium">-${directDiscount.toLocaleString('vi-VN')} đ</span>
                    </div>
                    ${orderDiscount > 0 ? `
                    <div class="flex justify-between items-center text-slate-600 font-normal">
                        <span>${orderVoucherTitleText}</span>
                        <span class="price text-red-500 font-medium">-${orderDiscount.toLocaleString('vi-VN')} đ</span>
                    </div>
                    ` : ''}
                    ${activeShippingVoucher ? `
                    <div class="flex justify-between items-center text-slate-600 font-normal">
                        <span>Ưu đãi vận chuyển (${activeShippingVoucher.code})</span>
                        <span class="text-blue-600 font-medium">Giảm tối đa <span class="price">${activeShippingVoucher.discountValue.toLocaleString('vi-VN')} đ</span></span>
                    </div>
                    ` : ''}
                </div>
            `;
        }

        const voucherBadgesHtml = [
            activeShippingVoucher ? `<span class="inline-block bg-blue-50 text-blue-600 border border-blue-200 font-semibold text-[12px] px-2 py-0.5 font-mono mr-1.5">${activeShippingVoucher.code}</span>` : '',
            activeOrderVoucher ? `<span class="inline-block bg-blue-50 text-blue-600 border border-blue-200 font-semibold text-[12px] px-2 py-0.5 font-mono">${activeOrderVoucher.code}</span>` : ''
        ].filter(Boolean).join('');

        cartFooter.innerHTML = `
            <div class="p-4 sm:p-6 border-t border-slate-100 bg-white space-y-3">
                <div>
                    <div class="font-tech flex justify-between items-center text-sm sm:text-base font-semibold uppercase tracking-wider text-slate-700 leading-none">
                        <span>Mã Giảm Giá</span>
                        <button onclick="openVoucherDrawer()" class="text-blue-600 hover:underline flex items-center gap-1 font-semibold text-sm sm:text-base cursor-pointer shrink-0">
                            <span>${hasAnyVoucher ? 'Đổi hoặc nhập mã' : 'Chọn hoặc nhập mã'}</span>
                            <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                    ${voucherBadgesHtml ? `<div class="pt-1.5 flex flex-wrap gap-y-1">${voucherBadgesHtml}</div>` : ''}
                </div>

                ${expandedHtml}

                <div class="flex justify-between items-center text-sm sm:text-base font-semibold uppercase text-slate-700 cursor-pointer pt-1" onclick="toggleSubtotalDetails()">
                    <div class="font-tech flex items-center gap-1 tracking-wider">
                        <span>Tạm Tính</span>
                        <i data-lucide="${arrowLucideIcon}" class="w-4 h-4 text-slate-600"></i>
                    </div>
                    <span class="price text-base font-semibold text-slate-900">${finalTotal.toLocaleString('vi-VN')} đ</span>
                </div>

                <button onclick="handleCheckoutRedirect()" ${hasStockError ? 'disabled' : ''} class="font-tech w-full py-3.5 text-md sm:text-xl uppercase tracking-wider transition text-center block ${checkoutBtnClass}">
                    Thanh toán
                </button>
            </div>
        `;
    }

    updateCartBadge();
    if (window.lucide) lucide.createIcons({ root: container });
    if (window.lucide && cartFooter) lucide.createIcons({ root: cartFooter });
}

function checkProductStock(productId, colorName, sizeName, requestedQty) {
    const product = typeof findProductAnywhere === 'function'
        ? findProductAnywhere(productId)
        : (typeof originalProducts !== 'undefined' ? originalProducts.find(p => p.id === productId) : null);

    if (!product) return { valid: true, maxStock: 999 };

    const colorObj = product.colors.find(c => c.name === colorName) || product.colors[0];
    if (!colorObj) return { valid: true, maxStock: 999 };

    const defaultSizes = [{ name: 'S', stock: 50 }, { name: 'M', stock: 15 }, { name: 'L', stock: 0 }, { name: 'XL', stock: 30 }, { name: 'XXL', stock: 40 }];
    const availableSizes = colorObj.sizes || defaultSizes;
    const sizeObj = availableSizes.find(s => s.name === sizeName);

    if (!sizeObj) return { valid: true, maxStock: 999 };

    const isOutOfStock = sizeObj.outOfStock || sizeObj.stock === 0;
    const maxStock = sizeObj.stock !== undefined ? sizeObj.stock : (isOutOfStock ? 0 : 50);

    return {
        valid: requestedQty <= maxStock && maxStock > 0,
        maxStock: maxStock,
        isOutOfStock: isOutOfStock
    };
}

function updateCartItemQty(index, delta) {
    const item = cartItems[index];
    if (!item) return;

    const newQty = item.quantity + delta;

    if (newQty <= 0) {
        removeCartItem(index);
        return;
    }

    const stockCheck = checkProductStock(item.productId, item.colorName, item.size, newQty);

    if (!stockCheck.valid && delta > 0) {
        showCartToast(`Rất tiếc! Kích cỡ ${item.size} chỉ còn lại ${stockCheck.maxStock} sản phẩm trong kho.`);
        return;
    }

    item.quantity = newQty;
    isManualShippingVoucher = false;
    sessionStorage.removeItem('inside_manual_ship_voucher');
    updateCartBadge();
    renderCartModalContent();
}

function handleCheckoutRedirect() {
    if (cartItems.length === 0) {
        if (typeof showCartToast === 'function') {
            showCartToast('Giỏ hàng của bạn đang trống!');
        }
        return;
    }

    for (let item of cartItems) {
        const stockCheck = checkProductStock(item.productId, item.colorName, item.size, item.quantity);
        if (stockCheck.isOutOfStock || stockCheck.maxStock === 0) {
            if (typeof showCartToast === 'function') {
                showCartToast(`Sản phẩm "${item.name}" (${item.colorName} - Size ${item.size}) đã hết hàng. Vui lòng xóa hoặc chọn phân loại khác!`);
            }
            return;
        }
        if (!stockCheck.valid) {
            if (typeof showCartToast === 'function') {
                showCartToast(`Sản phẩm "${item.name}" (${item.colorName} - Size ${item.size}) vượt quá tồn kho (Còn lại: ${stockCheck.maxStock}). Vui lòng điều chỉnh lại!`);
            }
            return;
        }
    }

    localStorage.setItem('inside_cart', JSON.stringify(cartItems));
    saveActiveVouchersToStorage();

    const pathname = window.location.pathname;
    const isInSubFolder = pathname.includes('/PRODUCT/') || pathname.includes('/product/') ||
        pathname.includes('/INSIDE/') || pathname.includes('/inside/') ||
        pathname.includes('/SOCK/') || pathname.includes('/sock/') ||
        pathname.includes('/TSHIRT/') || pathname.includes('/tshirt/');

    const prefix = isInSubFolder ? '../' : '';

    window.location.href = prefix + 'CHECKOUT/checkout.html';
}

function removeCartItem(index) {
    const removedItem = cartItems[index];
    if (removedItem) {
        cartItems.splice(index, 1);
        showCartToast(`${removedItem.name} đã được xóa thành công khỏi giỏ hàng`);
    }
    isManualShippingVoucher = false;
    sessionStorage.removeItem('inside_manual_ship_voucher');
    updateCartBadge();
    renderCartModalContent();
}

function toggleItemMenu(idx) {
    document.querySelectorAll('[id^="item-menu-"]').forEach((el, i) => {
        if (i !== idx) el.classList.add('hidden');
    });
    const menu = document.getElementById(`item-menu-${idx}`);
    if (menu) menu.classList.toggle('hidden');
}

function openVoucherDrawer() {
    if (typeof unifyVoucherFormUI === 'function') unifyVoucherFormUI();
    renderVoucherList();
    const drawer = document.getElementById('voucher-drawer');
    if (drawer) {
        drawer.classList.remove('hidden');
        setTimeout(() => {
            const overlay = document.getElementById('voucher-overlay');
            const panel = document.getElementById('voucher-panel');
            if (overlay) overlay.classList.remove('opacity-0');
            if (panel) panel.classList.remove('translate-x-full');
        }, 10);
    }
}

function closeVoucherDrawer() {
    const overlay = document.getElementById('voucher-overlay');
    const panel = document.getElementById('voucher-panel');
    const drawer = document.getElementById('voucher-drawer');
    if (overlay && panel && drawer) {
        overlay.classList.add('opacity-0');
        panel.classList.add('translate-x-full');
        setTimeout(() => drawer.classList.add('hidden'), 300);
    }
}

function copyVoucherCodeQuick(event, code) {
    event.stopPropagation();
    navigator.clipboard.writeText(code).then(() => {
        if (typeof showCartToast === 'function') {
            showCartToast(`Đã sao chép mã ưu đãi ${code}`);
        }
    });
}

(function injectScopedVoucherFont() {
    if (document.getElementById('scoped-voucher-font-style')) return;

    fetch('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&display=swap')
        .then(res => res.text())
        .then(cssText => {
            // Đổi tên font-family 'Montserrat' thành 'InsideVoucherFont' để không ảnh hưởng toàn trang
            const scopedCss = cssText.replace(/font-family:\s*['"]?Montserrat['"]?/gi, "font-family: 'InsideVoucherFont'");
            const style = document.createElement('style');
            style.id = 'scoped-voucher-font-style';
            style.textContent = `
                ${scopedCss}
                .voucher-scoped-font,
                .voucher-scoped-font * {
                    font-family: 'InsideVoucherFont', sans-serif !important;
                }
            `;
            document.head.appendChild(style);
        })
        .catch(err => console.error('Lỗi nạp font voucher:', err));
})();

function buildSingleVoucherCardHtml(v, currentSubtotal, selectFnName = 'selectVoucher') {
    const isSelected = v.isShipping
        ? (activeShippingVoucher && activeShippingVoucher.code === v.code)
        : (activeOrderVoucher && activeOrderVoucher.code === v.code);

    const canApply = currentSubtotal >= v.minOrder;
    const missingAmount = Math.max(0, v.minOrder - currentSubtotal);
    const progressPercent = v.minOrder > 0 ? Math.min(100, Math.round((currentSubtotal / v.minOrder) * 100)) : 100;

    const shortValue = v.discountType === 'percent'
        ? `${v.discountValue}<span class="text-sm sm:text-base font-bold ml-0.5">%</span>`
        : `${Math.round(v.discountValue / 1000)}<span class="text-xs sm:text-sm font-bold ml-0.5">K</span>`;

    let wrapperClass = '';
    let leftColClass = '';
    let plusColorClass = '';
    let actionBtnHtml = '';

    if (isSelected) {
        wrapperClass = 'border-[#1d3b8a] bg-[#f8faff] shadow-sm';
        leftColClass = 'bg-[#1d3b8a] text-white';
        plusColorClass = 'text-blue-300';
        actionBtnHtml = `
            <button type="button" onclick="${selectFnName}('${v.code}')" 
                class="px-3.5 py-1.5 bg-[#1d3b8a] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.15em] hover:bg-blue-950 transition cursor-pointer flex items-center gap-1.5">
                <span>ĐANG DÙNG</span>
                <span class="text-blue-200">✓</span>
            </button>`;
    } else if (canApply) {
        wrapperClass = 'border-slate-200 bg-white hover:border-slate-900 transition-colors duration-200';
        leftColClass = v.isShipping ? 'bg-blue-600 text-white' : 'bg-[#111111] text-white';
        plusColorClass = v.isShipping ? 'text-white' : 'text-blue-400';
        actionBtnHtml = `
            <button type="button" onclick="${selectFnName}('${v.code}')" 
                class="px-4 py-1.5 ${v.isShipping ? 'bg-blue-600 hover:bg-blue-700' : 'bg-[#111111] hover:bg-slate-800'} text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.15em] transition cursor-pointer">
                ÁP DỤNG
            </button>`;
    } else {
        wrapperClass = 'border-slate-200/90 bg-white';
        leftColClass = 'bg-[#f4f4f5] text-slate-500 border-r border-slate-200/80';
        plusColorClass = 'text-slate-400';
        actionBtnHtml = `
            <span class="px-2.5 py-1 border border-slate-200 bg-slate-50 text-slate-400 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] select-none">
                CHƯA ĐỦ ĐK
            </span>`;
    }

    return `
    <div class="group my-3 border ${wrapperClass} flex items-stretch overflow-hidden voucher-scoped-font relative">
        <div class="w-24 sm:w-28 shrink-0 ${leftColClass} p-3 flex flex-col items-center justify-between text-center select-none relative">
            <span class="w-2 h-2 rounded-full bg-white opacity-90 shadow-inner"></span>
            <div class="my-1.5">
                <span class="block text-[8px] font-bold uppercase tracking-[0.22em] opacity-80 mb-0.5">${v.isShipping ? 'SHIP' : 'GIẢM'}</span>
                <div class="text-2xl sm:text-[26px] font-black tracking-tighter leading-none flex items-baseline justify-center">
                    ${shortValue}
                </div>
            </div>
            <div class="w-full pt-1.5 border-t border-dashed ${canApply || isSelected ? 'border-white/25' : 'border-slate-300'}">
                <span class="text-[8px] font-black tracking-[0.2em] uppercase">
                    INSIDE<span class="${plusColorClass} font-black">+</span>
                </span>
            </div>
        </div>

        <div class="flex-1 p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
            <div>
                <div class="flex items-center justify-between gap-2 mb-1.5">
                    <span class="text-[9px] font-bold uppercase tracking-[0.18em] ${isSelected ? 'text-[#1d3b8a]' : (v.isShipping ? 'text-blue-600' : 'text-slate-400')}">
                        ${isSelected ? '● ĐÃ CHỌN ƯU ĐÃI' : (v.isShipping ? 'VOUCHER VẬN CHUYỂN' : 'PRIVILEGE OFFER')}
                    </span>
                    <button type="button" onclick="copyVoucherCodeQuick(event, '${v.code}')" title="Nhấn để sao chép mã"
                        class="inline-flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 text-slate-800 font-mono text-[11px] font-bold tracking-wider transition cursor-pointer">
                        <span>${v.code}</span>
                    </button>
                </div>

                <h4 class="font-extrabold text-sm sm:text-[15px] uppercase tracking-tight ${canApply || isSelected ? 'text-slate-900' : 'text-slate-600'} leading-snug truncate">
                    ${v.title}
                </h4>
                <p class="text-[11px] sm:text-xs text-slate-500 font-normal mt-0.5 line-clamp-1">
                    ${v.desc}
                </p>
            </div>

            ${!canApply ? `
            <div class="mt-2.5 pt-2 border-t border-slate-100">
                <div class="flex justify-between items-center text-[10px] text-slate-500 mb-1">
                    <span>Mua thêm <strong class="text-slate-800 font-bold">${missingAmount.toLocaleString('vi-VN')}đ</strong> để mở khóa</span>
                    <span class="font-mono font-semibold text-slate-400">${progressPercent}%</span>
                </div>
                <div class="w-full h-[2px] bg-slate-100 overflow-hidden">
                    <div class="h-full bg-slate-800 transition-all duration-500" style="width: ${progressPercent}%"></div>
                </div>
            </div>
            ` : ''}

            <div class="flex items-center justify-between gap-2 pt-2.5 mt-2 ${canApply ? 'border-t border-slate-100' : ''}">
                <span class="text-[11px] text-slate-400 font-medium truncate">
                    ${v.minOrder > 0 ? `Đơn từ ${v.minOrder.toLocaleString('vi-VN')}đ` : 'Áp dụng mọi đơn'}
                </span>
                <div class="shrink-0">${actionBtnHtml}</div>
            </div>
        </div>
    </div>`;
}

function renderGroupedVoucherSections(container, currentSubtotal, selectFnName = 'selectVoucher') {
    if (!container) return;

    if (!availableVouchers || availableVouchers.length === 0) {
        container.innerHTML = `<div class="py-12 text-center text-slate-400 text-xs uppercase tracking-widest font-medium">Hiện chưa có mã ưu đãi khả dụng</div>`;
        return;
    }

    // Sắp xếp giảm dần theo mức giảm để voucher tốt nhất luôn đứng đầu nhóm
    const shippingList = availableVouchers.filter(v => v.isShipping);
    const otherList = availableVouchers.filter(v => !v.isShipping);

    let html = '';

    // 1. KHU VỰC VOUCHER VẬN CHUYỂN (ĐỨNG TRƯỚC)
    if (shippingList.length > 0) {
        html += `
            <div class="mb-6">
                <div class="flex items-center justify-between border-b border-slate-200 pb-2 mb-2.5">
                    <span class="text-xs font-extrabold uppercase tracking-wider text-blue-600">1. Voucher vận chuyển</span>
                    <span class="text-[11px] font-bold ${activeShippingVoucher ? 'text-blue-600' : 'text-slate-400'}">${activeShippingVoucher ? '1/1' : '0/1'}</span>
                </div>
                ${shippingList.map(v => buildSingleVoucherCardHtml(v, currentSubtotal, selectFnName)).join('')}
            </div>
        `;
    }

    // 2. KHU VỰC VOUCHER CÒN LẠI (ĐỨNG SAU)
    if (otherList.length > 0) {
        html += `
            <div>
                <div class="flex items-center justify-between border-b border-slate-200 pb-2 mb-2.5">
                    <span class="text-xs font-extrabold uppercase tracking-wider text-slate-900">2. Voucher ưu đãi đơn hàng</span>
                    <span class="text-[11px] font-bold ${activeOrderVoucher ? 'text-[#1d3b8a]' : 'text-slate-400'}">${activeOrderVoucher ? '1/1' : '0/1'}</span>
                </div>
                ${otherList.map(v => buildSingleVoucherCardHtml(v, currentSubtotal, selectFnName)).join('')}
            </div>
        `;
    }

    container.innerHTML = html;
}

function renderVoucherList() {
    const container = document.getElementById('voucher-list-container');
    if (!container) return;
    const currentSubtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
    syncBestShippingVoucher(currentSubtotal, false);
    renderGroupedVoucherSections(container, currentSubtotal, 'selectVoucher');
}

function selectVoucher(code, silent = false) {
    const cleanCode = String(code || '').trim().toUpperCase();
    const v = availableVouchers.find(item => item.code === cleanCode);
    if (!v) return { status: 'not_found' };

    const currentSubtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
    const currentSelectedInGroup = v.isShipping ? activeShippingVoucher : activeOrderVoucher;

    // Bấm lại mã đang chọn -> Bỏ chọn mã đó
    if (currentSelectedInGroup && currentSelectedInGroup.code === cleanCode) {
        if (silent) {
            renderVoucherList();
            renderCartModalContent();
            return { status: 'applied' };
        }

        if (v.isShipping) {
            activeShippingVoucher = null;
            isManualShippingVoucher = true;
            sessionStorage.setItem('inside_manual_ship_voucher', 'true');
        } else {
            activeOrderVoucher = null;
        }

        saveActiveVouchersToStorage();
        if (typeof showCartToast === 'function') showCartToast(`Đã bỏ chọn mã ${cleanCode}`);
        renderVoucherList();
        renderCartModalContent();
        return { status: 'removed' };
    }

    // Kiểm tra đơn tối thiểu
    if (currentSubtotal < v.minOrder) {
        const missing = (v.minOrder - currentSubtotal).toLocaleString('vi-VN');
        const minOrderFormatted = v.minOrder.toLocaleString('vi-VN');
        if (!silent && typeof showCartToast === 'function') {
            showCartToast(`Đơn hàng cần mua thêm ${missing}đ (tối thiểu ${minOrderFormatted}đ) để áp dụng mã này!`);
        }
        return { status: 'insufficient', missing, minOrder: minOrderFormatted };
    }

    // Áp dụng mã vào đúng nhóm (tự thay thế mã cũ cùng nhóm, giữ nguyên nhóm còn lại)
    if (v.isShipping) {
        activeShippingVoucher = v;
        isManualShippingVoucher = true;
        sessionStorage.setItem('inside_manual_ship_voucher', 'true');
    } else {
        activeOrderVoucher = v;
    }

    saveActiveVouchersToStorage();
    if (!silent && typeof showCartToast === 'function') {
        showCartToast(`Đã áp dụng ${v.isShipping ? 'mã vận chuyển' : 'mã ưu đãi'} ${cleanCode}`);
    }
    renderVoucherList();
    renderCartModalContent();
    return { status: 'applied' };
}

function applyManualVoucher() {
    const input = document.getElementById('manual-voucher-input') || document.getElementById('voucher-modal-input');
    if (!input) return;
    const code = input.value.trim().toUpperCase();

    if (!code) {
        if (activeOrderVoucher || activeShippingVoucher) {
            closeVoucherDrawer();
            return;
        }
        if (typeof showCartToast === 'function') {
            showCartToast('Vui lòng nhập hoặc chọn một mã ưu đãi!');
        }
        return;
    }

    const res = selectVoucher(code, false);
    if (res.status === 'not_found') {
        if (typeof showCartToast === 'function') showCartToast('Mã ưu đãi không hợp lệ hoặc đã hết hạn!');
    } else if (res.status === 'applied') {
        input.value = '';
        closeVoucherDrawer();
    }
}

function handleManualVoucherInput() {
    const input = document.getElementById('manual-voucher-input') || document.getElementById('voucher-modal-input');
    const btn = document.getElementById('btn-apply-manual-voucher') || document.getElementById('btn-apply-voucher-modal');
    if (!input || !btn) return;

    const baseBtnClass = "h-11 sm:h-12 px-5 sm:px-6 font-bold text-xs sm:text-sm uppercase tracking-[0.15em] transition shrink-0 flex items-center justify-center";

    if (input.value.trim().length > 0) {
        btn.disabled = false;
        btn.className = `${baseBtnClass} bg-slate-950 text-white hover:bg-black cursor-pointer`;
    } else {
        btn.disabled = true;
        btn.className = `${baseBtnClass} bg-slate-200 text-slate-400 cursor-not-allowed`;
    }
}

// --- 6. FORM THÊM NHANH VÀO GIỎ HÀNG (QUICK ADD MODAL) ---

function attachQuickAddHoverEvents() {
    document.querySelectorAll('.product-card, [data-product-id]').forEach(card => {
        const imgWrapper = card.querySelector('.product-img-wrapper') || card.querySelector('div:has(img)');
        if (!imgWrapper || imgWrapper.querySelector('.quick-add-btn')) return;

        imgWrapper.style.position = 'relative';

        const btn = document.createElement('button');
        btn.className = "quick-add-btn absolute bottom-3 right-3 w-9 h-9 rounded-full bg-[#1d3b8a] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 shadow-lg cursor-pointer z-10";
        btn.innerHTML = `<svg class="w-5 h-5 stroke-[2]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>`;

        const productId = card.getAttribute('data-product-id') || card.dataset.id;
        btn.onclick = (e) => {
            e.stopPropagation();
            openQuickAddToCartModal(productId);
        };

        imgWrapper.appendChild(btn);
    });
}

let quickAddSavedScrollY = 0;

(function injectQuickAddStyles() {
    if (document.getElementById('quick-add-styles')) return;
    const style = document.createElement('style');
    style.id = 'quick-add-styles';
    style.textContent = `
        @keyframes quickAddMobileIn { from { transform: translateY(100%); } to { transform: translateY(0); } }
        @keyframes quickAddMobileOut { from { transform: translateY(0); } to { transform: translateY(100%); } }
        @keyframes quickAddPcIn { from { transform: translateY(-20px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        @keyframes quickAddPcOut { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-20px); opacity: 0; } }

        .quick-add-modal-content { animation: quickAddMobileIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .quick-add-modal-content.is-closing { animation: quickAddMobileOut 0.25s ease-in forwards !important; }

        @media (min-width: 640px) {
            .quick-add-modal-content { animation: quickAddPcIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
            .quick-add-modal-content.is-closing { animation: quickAddPcOut 0.25s ease-in forwards !important; }
        }
    `;
    document.head.appendChild(style);
})();

function openQuickAddToCartModal(productId) {
    quickAddToCartProduct = typeof findProductAnywhere === 'function'
        ? findProductAnywhere(productId)
        : (typeof originalProducts !== 'undefined' ? originalProducts.find(x => x.id === productId) : null);

    if (!quickAddToCartProduct) return;

    quickAddToCartColorIdx = 0;
    quickAddToCartSize = null;
    quickAddImageIdx = 0;
    quickAddToCartQty = 1;

    let modal = document.getElementById('quick-add-cart-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'quick-add-cart-modal';
        modal.className = "fixed inset-0 z-[9999] bg-black/50 transition-opacity duration-300 opacity-0 hidden";
        document.body.appendChild(modal);
    }

    renderQuickAddToCartModalContent();

    modal.classList.remove('hidden');
    requestAnimationFrame(() => {
        modal.classList.remove('opacity-0');
    });

    quickAddSavedScrollY = window.scrollY || document.documentElement.scrollTop;
    document.body.classList.add('drawer-open');
    document.body.style.top = `-${quickAddSavedScrollY}px`;
}

function closeQuickAddToCartModal() {
    const modal = document.getElementById('quick-add-cart-modal');
    if (!modal || modal.classList.contains('hidden')) return;

    const modalContent = modal.querySelector('.quick-add-modal-content');
    if (modalContent) modalContent.classList.add('is-closing');
    modal.classList.add('opacity-0');

    setTimeout(() => {
        modal.classList.add('hidden');
        if (modalContent) modalContent.classList.remove('is-closing');
        document.body.classList.remove('drawer-open');
        document.body.style.top = '';
        window.scrollTo(0, quickAddSavedScrollY);
    }, 250);
}

function selectQuickAddColor(colorIdx) {
    if (quickAddToCartColorIdx === colorIdx) return;
    quickAddToCartColorIdx = colorIdx;
    quickAddToCartSize = null;
    quickAddImageIdx = 0;
    updateQuickAddModalDOM();
}

function selectQuickAddSize(sizeName) {
    quickAddToCartSize = sizeName;
    updateQuickAddModalDOM();
}

function changeQuickAddImage(delta) {
    if (!quickAddToCartProduct) return;
    const activeColor = quickAddToCartProduct.colors[quickAddToCartColorIdx] || quickAddToCartProduct.colors[0];
    const images = activeColor.images || [];
    if (images.length === 0) return;

    quickAddImageIdx = (quickAddImageIdx + delta + images.length) % images.length;
    updateQuickAddModalDOM();
}

function updateQuickAddModalDOM() {
    const modal = document.getElementById('quick-add-cart-modal');
    if (!modal || !quickAddToCartProduct) return;

    const p = quickAddToCartProduct;
    const categoryTag = (p.category || 'INSIDE').toString().trim().toUpperCase();
    const activeColor = p.colors[quickAddToCartColorIdx] || p.colors[0];
    const images = activeColor.images && activeColor.images.length > 0
        ? activeColor.images
        : ["https://images.unsplash.com/photo-1588850561407-ed78c282e89b?auto=format&fit=crop&q=80&w=600"];

    if (quickAddImageIdx >= images.length) quickAddImageIdx = 0;
    const currentImg = images[quickAddImageIdx];

    modal.querySelectorAll('img').forEach(img => {
        if (!img.classList.contains('pointer-events-none') && img.parentElement.classList.contains('aspect-[4/5]')) {
            img.src = currentImg;
        } else if (img.classList.contains('pointer-events-none')) {
            img.src = currentImg;
        }
    });

    modal.querySelectorAll('span').forEach(sp => {
        if (sp.innerText && /^\d+\/\d+$/.test(sp.innerText.trim())) {
            sp.innerText = `${quickAddImageIdx + 1}/${images.length}`;
        }
    });

    const colorLabelNodes = modal.querySelectorAll('#quick-add-color-name-mobile, #quick-add-color-name-pc');
    if (colorLabelNodes.length > 0) {
        colorLabelNodes.forEach(node => node.innerText = activeColor.name);
    } else {
        modal.querySelectorAll('strong').forEach(str => {
            if (str.previousSibling && str.previousSibling.textContent && str.previousSibling.textContent.includes('Màu:')) {
                str.innerText = activeColor.name;
            }
        });
    }

    modal.querySelectorAll('button[onclick^="selectQuickAddColor"]').forEach((btn) => {
        const match = btn.getAttribute('onclick').match(/\d+/);
        if (!match) return;
        const btnColorIdx = parseInt(match[0], 10);
        const isSelected = btnColorIdx === quickAddToCartColorIdx;
        const strikeClass = btn.classList.contains('color-out-of-stock') ? 'color-out-of-stock' : '';

        if (isSelected) {
            btn.className = `w-6 h-6 rounded-full border ring-2 ring-slate-900 ring-offset-2 transition-all cursor-pointer block relative ${strikeClass}`;
        } else {
            btn.className = `w-6 h-6 rounded-full border border-slate-300 hover:border-slate-400 transition-all cursor-pointer block relative ${strikeClass}`;
        }
    });

    const defaultSizes = [{ name: 'S', stock: 50 }, { name: 'M', stock: 15 }, { name: 'L', stock: 0 }, { name: 'XL', stock: 30 }, { name: 'XXL', stock: 40 }];
    const availableSizes = activeColor.sizes || defaultSizes;
    const selectedSizeObj = availableSizes.find(s => s.name === quickAddToCartSize);

    let stockBadgeHtml = '';
    let isBtnDisabled = false;

    if (!quickAddToCartSize) {
        stockBadgeHtml = `
            <span class="inline-block bg-[#f8f9fa] text-slate-800 border-l-2 border-slate-900 text-[11px] uppercase tracking-[0.1em] px-2.5 py-0.5 font-semibold">
                Chọn kích cỡ
            </span>
        `;
        isBtnDisabled = true;
    } else if (selectedSizeObj) {
        const isOutOfStock = selectedSizeObj.outOfStock || Number(selectedSizeObj.stock) === 0;
        const maxStock = selectedSizeObj.stock !== undefined ? Number(selectedSizeObj.stock) : (isOutOfStock ? 0 : 50);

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

    const stockBoxes = modal.querySelectorAll('.quick-add-stock-box');
    if (stockBoxes.length > 0) {
        stockBoxes.forEach(box => {
            box.innerHTML = `
                <span class="text-slate-500 text-sm sm:text-base">Kích cỡ:</span>
                ${quickAddToCartSize ? `<strong class="text-slate-800 font-bold text-sm sm:text-base">${quickAddToCartSize}</strong>` : ''}
                ${stockBadgeHtml}
            `;
        });
    }

    modal.querySelectorAll('button[onclick^="selectQuickAddSize"]').forEach(btn => {
        const sizeName = btn.innerText.trim();
        const sizeObj = availableSizes.find(s => s.name === sizeName);
        const isSelected = quickAddToCartSize === sizeName;
        const isOutOfStock = sizeObj ? (sizeObj.outOfStock || Number(sizeObj.stock) === 0) : false;

        let style = '';
        if (isSelected) {
            style = 'bg-[#222222] text-white border-[#222222] font-bold';
        } else if (isOutOfStock) {
            style = 'bg-slate-50 text-slate-300 border-slate-200 font-normal cursor-not-allowed';
        } else {
            style = 'bg-white text-slate-800 border-slate-200 hover:border-slate-400 font-medium';
        }

        btn.className = `font-tech w-10 h-10 border text-[14px] transition-all flex items-center justify-center cursor-pointer ${style}`;
    });

    const btnClass = !isBtnDisabled
        ? "bg-[#222222] text-white hover:bg-black cursor-pointer font-bold"
        : "bg-[#cccccc] text-white cursor-not-allowed font-bold";

    modal.querySelectorAll('button[onclick="submitQuickAddToCart()"]').forEach(btn => {
        btn.disabled = isBtnDisabled;
        const isDesktopBtn = btn.closest('.hidden.sm\\:block') !== null;
        btn.className = isDesktopBtn
            ? `font-tech w-full py-3.5 text-lg uppercase tracking-wider transition ${btnClass}`
            : `font-tech w-full py-3.5 text-md uppercase tracking-wider transition text-center block ${btnClass}`;
    });
}

let quickAddTouchStartX = 0;

function handleQuickAddTouchStart(e) {
    quickAddTouchStartX = e.touches[0].clientX;
}

function handleQuickAddTouchEnd(e) {
    const touchEndX = e.changedTouches[0].clientX;
    const deltaX = touchEndX - quickAddTouchStartX;
    if (Math.abs(deltaX) > 40) {
        if (deltaX < 0) {
            changeQuickAddImage(1);
        } else {
            changeQuickAddImage(-1);
        }
    }
}

let quickAddToCartQty = 1;

function renderQuickAddToCartModalContent() {
    const modal = document.getElementById('quick-add-cart-modal');
    if (!modal || !quickAddToCartProduct) return;

    const p = quickAddToCartProduct;
    const categoryTag = (p.category || 'INSIDE').toString().trim().toUpperCase();
    const activeColor = p.colors[quickAddToCartColorIdx] || p.colors[0];
    const images = activeColor.images && activeColor.images.length > 0
        ? activeColor.images
        : ["https://images.unsplash.com/photo-1588850561407-ed78c282e89b?auto=format&fit=crop&q=80&w=600"];

    if (quickAddImageIdx >= images.length) quickAddImageIdx = 0;
    const currentImg = images[quickAddImageIdx];

    const hasDiscount = p.originalPrice && p.originalPrice > p.price;
    const origPriceFormatted = hasDiscount ? p.originalPrice.toLocaleString('vi-VN') : '';
    const discountPercent = hasDiscount ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;

    const colorsHtml = p.colors.map((c, idx) => {
        const isSelected = idx === quickAddToCartColorIdx;

        const isColorOutOfStock = (typeof checkColorOutOfStock === 'function')
            ? checkColorOutOfStock(c)
            : (c.outOfStock || (c.sizes && c.sizes.length > 0 && c.sizes.every(s => Boolean(s.outOfStock) || s.stock === 0)));

        const ringStyle = isSelected ? 'ring-2 ring-slate-900 ring-offset-2' : 'border-slate-300';
        const strikeClass = isColorOutOfStock ? 'color-out-of-stock' : '';

        return `<div class="p-1 shrink-0 flex items-center justify-center">
        <button onclick="selectQuickAddColor(${idx})" 
            class="w-6 h-6 rounded-full border ${ringStyle} ${strikeClass} transition-all cursor-pointer block relative" 
            style="background-color: ${c.hex || '#000'};" title="${c.name}"></button>
    </div>`;
    }).join('');

    const defaultSizes = [{ name: 'S', stock: 50 }, { name: 'M', stock: 15 }, { name: 'L', stock: 0 }, { name: 'XL', stock: 30 }, { name: 'XXL', stock: 40 }];
    const availableSizes = activeColor.sizes || defaultSizes;
    const selectedSizeObj = availableSizes.find(s => s.name === quickAddToCartSize);

    let stockBadgeHtml = '';
    let isBtnDisabled = false;
    let maxStock = 999;

    if (!quickAddToCartSize) {
        stockBadgeHtml = `
            <span class="inline-block bg-[#f8f9fa] text-slate-800 border-l-2 border-slate-900 text-[11px] uppercase tracking-[0.1em] px-2.5 py-0.5 font-semibold">
                Chọn kích cỡ
            </span>
        `;
        isBtnDisabled = true;
    } else if (selectedSizeObj) {
        const isOutOfStock = selectedSizeObj.outOfStock || Number(selectedSizeObj.stock) === 0;
        maxStock = selectedSizeObj.stock !== undefined ? Number(selectedSizeObj.stock) : (isOutOfStock ? 0 : 50);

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

    const btnClass = !isBtnDisabled
        ? "bg-[#222222] text-white hover:bg-black cursor-pointer font-bold"
        : "bg-[#cccccc] text-white cursor-not-allowed font-bold";

    const sizesHtml = availableSizes.map(s => {
        const isSelected = quickAddToCartSize === s.name;
        const isOutOfStock = s.outOfStock || Number(s.stock) === 0;

        let style = '';
        if (isSelected) {
            style = 'bg-[#222222] text-white border-[#222222] font-bold';
        } else if (isOutOfStock) {
            style = 'bg-slate-50 text-slate-300 border-slate-200 font-normal';
        } else {
            style = 'bg-white text-slate-800 border-slate-200 hover:border-slate-400 font-medium';
        }

        return `<button onclick="selectQuickAddSize('${s.name}')" class="font-tech w-10 h-10 border text-[14px] transition flex items-center justify-center cursor-pointer ${style}">${s.name}</button>`;
    }).join('');

    modal.innerHTML = `
        <div class="fixed inset-0 z-[200] flex items-end sm:items-center justify-center" onclick="closeQuickAddToCartModal()">
            <div onclick="event.stopPropagation()" class="quick-add-modal-content bg-white w-full sm:max-w-3xl rounded-none sm:rounded-sm overflow-hidden shadow-2xl relative max-h-[90vh] sm:max-h-none overflow-y-auto">
                
                <div class="flex justify-between items-center px-5 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
                    <h3 class="font-tech font-semibold text-xl sm:text-2xl text-slate-900">Thêm nhanh vào giỏ</h3>
                    <button onclick="closeQuickAddToCartModal()" class="text-slate-900 hover:text-black font-bold text-3xl cursor-pointer">&times;</button>
                </div>

                <!-- 1. GIAO DIỆN MOBILE -->
              <div class="block sm:hidden p-4 space-y-4">
                  <div class="flex gap-4 items-start">
                      <div class="w-40 aspect-[3/4] bg-slate-100 rounded-sm overflow-hidden shrink-0 relative select-none"
                           ontouchstart="handleQuickAddTouchStart(event)" 
                           ontouchend="handleQuickAddTouchEnd(event)">
                          <img src="${currentImg}" class="w-full h-full object-cover pointer-events-none">
                          <span class="price absolute bottom-1 right-1 bg-black/60 text-white text-[11px] px-1.5 py-0.5 rounded-full font-medium">${quickAddImageIdx + 1}/${images.length}</span>
                      </div>

                      <div class="flex-1 min-w-0 space-y-3">
                          <!-- Khu vực 1: Danh mục + Tên + Mã SKU -->
                          <div>
                              <span class="font-tech bg-[#f0f0f0] text-slate-600 px-1.5 py-1 text-[11px] font-bold leading-none block w-fit mb-1.5">${categoryTag}</span>
                              <h4 class="font-medium text-lg text-slate-900 leading-snug truncate" title="${p.name}">${p.name}</h4>
                              <p class="font-tech text-slate-400 text-[11px] mt-0.5">SKU: ${typeof formatProductCode === 'function' ? formatProductCode(p.id, p.category) : p.id}</p>
                          </div>

                          <!-- Khu vực 2: Giá gốc + Giá bán -->
                          <div class="pt-2.5 space-y-0.5">
                              ${hasDiscount ? `
                              <div class="flex items-baseline gap-2">
                                  <span class="price text-slate-400 line-through text-[13px]">${origPriceFormatted} đ</span>
                                  <span class="font-tech bg-slate-100 text-slate-600 px-1 py-0.2 font-medium text-[12px]">-${discountPercent}%</span>
                              </div>
                              ` : ''}
                              <p class="price text-lg font-medium text-slate-900">${p.price.toLocaleString('vi-VN')} đ</p>
                          </div>
                      </div>
                  </div>

                  <div>
                      <span class="text-slate-700 text-sm font-medium">Màu: <strong id="quick-add-color-name-mobile" class="text-slate-900 font-semibold">${activeColor.name}</strong></span>
                      <div class="flex gap-1 pt-1 overflow-x-auto no-scrollbar items-center">${colorsHtml}</div>
                  </div>

                  <div>
                      <div class="quick-add-stock-box flex items-center gap-2 mb-2">
                          <span class="text-slate-700 text-sm font-medium">Kích cỡ:</span>
                          ${quickAddToCartSize ? `<strong class="text-slate-900 font-semibold text-sm">${quickAddToCartSize}</strong>` : ''}
                          ${stockBadgeHtml}
                      </div>
                      <div class="flex gap-2 flex-wrap">${sizesHtml}</div>
                  </div>

                  <div class="pt-2">
                      <button onclick="submitQuickAddToCart()" ${isBtnDisabled ? 'disabled' : ''} class="font-tech w-full py-3.5 text-md sm:text-lg uppercase tracking-wider transition text-center block ${btnClass}">
                          Thêm vào giỏ hàng
                      </button>
                  </div>
              </div>

                <!-- 2. GIAO DIỆN DESKTOP -->
              <div class="hidden sm:block p-6">
                  <div class="grid grid-cols-2 gap-8 items-start">

                      <div class="flex flex-col items-center">
                          <div class="w-full aspect-[4/5] bg-[#f8f8f8] flex items-center justify-center p-0 overflow-hidden rounded-sm">
                              <img src="${currentImg}" class="w-full h-full object-cover transition-all duration-300">
                          </div>

                          <div class="flex items-center justify-center gap-4 mt-5 border border-slate-200 rounded-full px-5 py-1.5 text-sm sm:text-base text-slate-700 bg-white">
                              <button onclick="changeQuickAddImage(-1)" class="hover:text-black font-bold px-1 cursor-pointer">&lt;</button>
                              <span class="price font-medium">${quickAddImageIdx + 1}/${images.length}</span>
                              <button onclick="changeQuickAddImage(1)" class="hover:text-black font-bold px-1 cursor-pointer">&gt;</button>
                          </div>
                      </div>

                      <div class="flex flex-col justify-between h-full space-y-4 text-sm sm:text-base">
                          <div class="space-y-3">
                              <div>
                                  <span class="font-tech bg-[#f0f0f0] text-slate-600 px-2 py-0.5 text-[12px] font-medium inline-block mb-1.5">${categoryTag}</span>
                                  <h4 class="font-medium text-2xl font-black text-slate-900 leading-snug">${p.name}</h4>
                                  <p class="font-tech text-slate-400 text-sm mt-0.5">SKU: ${typeof formatProductCode === 'function' ? formatProductCode(p.id, p.category) : p.id}</p>
                              </div>

                             ${hasDiscount ? `
                              <div class="flex items-baseline gap-2 pt-0.5">
                                  <span class="price text-slate-400 line-through text-base">${origPriceFormatted} đ</span>
                                  <span class="font-tech bg-slate-100 text-slate-600 px-1 py-0.2 font-medium text-base">-${discountPercent}%</span>
                              </div>
                              ` : ''}
                              <p class="price text-xl font-medium text-slate-900">${p.price.toLocaleString('vi-VN')} đ</p>

                              <div class="pt-2">
                                  <span class="text-slate-700 font-medium">Màu: <strong id="quick-add-color-name-pc" class="text-slate-900 font-semibold">${activeColor.name}</strong></span>
                                  <div class="flex gap-1 pt-1 items-center">${colorsHtml}</div>
                              </div>

                              <div class="pt-2">
                                  <div class="quick-add-stock-box flex items-center gap-2 mb-2.5">
                                      <span class="text-slate-700 font-medium">Kích cỡ:</span>
                                      ${quickAddToCartSize ? `<strong class="font-semibold text-slate-900 text-base">${quickAddToCartSize}</strong>` : ''}
                                      ${stockBadgeHtml}
                                  </div>
                                  <div class="flex gap-2 flex-wrap">${sizesHtml}</div>
                              </div>
                          </div>

                          <div class="pt-6 mt-4">
                              <button onclick="submitQuickAddToCart()" ${isBtnDisabled ? 'disabled' : ''} class="font-tech w-full py-3.5 text-lg uppercase tracking-wider transition ${btnClass}">
                                  Thêm vào giỏ hàng
                              </button>
                          </div>
                      </div>

                  </div>
              </div>

            </div>
        </div>
    `;
}

function submitQuickAddToCart() {
    if (!quickAddToCartProduct || !quickAddToCartSize) return;

    const activeColor = quickAddToCartProduct.colors[quickAddToCartColorIdx] || quickAddToCartProduct.colors[0];

    const existingIndex = cartItems.findIndex(item =>
        item.productId === quickAddToCartProduct.id &&
        item.colorName === activeColor.name &&
        item.size === quickAddToCartSize
    );

    if (existingIndex > -1) {
        cartItems[existingIndex].quantity += 1;
    } else {
        cartItems.push({
            productId: quickAddToCartProduct.id,
            name: quickAddToCartProduct.name,
            price: quickAddToCartProduct.price,
            originalPrice: Number(quickAddToCartProduct.originalPrice) || 0,
            colorName: activeColor.name,
            image: activeColor.images[0],
            size: quickAddToCartSize,
            quantity: 1,
            category: quickAddToCartProduct.category || 'inside'
        });
    }

    closeQuickAddToCartModal();
    updateCartBadge();
    showCartToast(`Đã thêm ${quickAddToCartProduct.name} (Size ${quickAddToCartSize}) vào giỏ hàng`);
}

// --- 7. HÀM HỖ TRỢ QUICK EDIT & ĐIỀU HƯỚNG ---

function findProductAnywhere(productId) {
    const cleanId = String(productId || '').trim();

    if (typeof originalProducts !== 'undefined' && Array.isArray(originalProducts)) {
        const found = originalProducts.find(x => String(x.id).trim() === cleanId);
        if (found) return found;
    }

    if (cachedAllProductsMap[cleanId]) {
        return cachedAllProductsMap[cleanId];
    }

    const cartItem = cartItems.find(x => String(x.productId).trim() === cleanId);
    if (cartItem && cartItem.colorsData) {
        return {
            id: cartItem.productId,
            name: cartItem.name,
            price: cartItem.price,
            originalPrice: cartItem.originalPrice || 0,
            colors: cartItem.colorsData
        };
    }

    if (cartItem) {
        return {
            id: cartItem.productId,
            name: cartItem.name,
            price: cartItem.price,
            originalPrice: cartItem.originalPrice || 0,
            colors: [{
                name: cartItem.colorName,
                hex: "#000000",
                images: [cartItem.image],
                sizes: [{ name: cartItem.size, stock: 50 }]
            }]
        };
    }

    return null;
}

async function openQuickEdit(idx) {
    toggleItemMenu(idx);
    editingCartItemIndex = idx;
    const item = cartItems[idx];
    if (!item) return;

    await ensureAllProductsLoaded();
    const p = findProductAnywhere(item.productId);
    if (!p) return;

    quickEditColorIdx = p.colors.findIndex(c => c.name === item.colorName);
    if (quickEditColorIdx === -1) quickEditColorIdx = 0;
    quickEditSelectedSize = item.size;

    renderQuickEditDrawer();

    const drawer = document.getElementById('quick-edit-drawer');
    if (drawer) {
        drawer.classList.remove('hidden');
        setTimeout(() => {
            const overlay = document.getElementById('quick-edit-overlay');
            const panel = document.getElementById('quick-edit-panel');
            if (overlay) overlay.classList.remove('opacity-0');
            if (panel) panel.classList.remove('translate-x-full');
        }, 10);
    }
}

function selectQuickEditColor(colorIdx) {
    quickEditColorIdx = colorIdx;
    renderQuickEditDrawer();
}

function selectQuickEditSize(sizeName) {
    quickEditSelectedSize = sizeName;
    renderQuickEditDrawer();
}

function renderQuickEditDrawer() {
    const container = document.getElementById('quick-edit-drawer-body') || document.getElementById('quick-edit-panel');
    if (!container || editingCartItemIndex === null || !cartItems[editingCartItemIndex]) return;

    const item = cartItems[editingCartItemIndex];
    const product = typeof findProductAnywhere === 'function'
        ? findProductAnywhere(item.productId)
        : originalProducts.find(p => p.id === item.productId);

    if (!product) return;

    const currentColorIdx = (typeof quickEditColorIdx !== 'undefined' && quickEditColorIdx !== null)
        ? quickEditColorIdx
        : product.colors.findIndex(c => c.name === item.colorName);

    const activeColor = product.colors[currentColorIdx] || product.colors[0];
    const activeSize = (typeof quickEditSelectedSize !== 'undefined' && quickEditSelectedSize)
        ? quickEditSelectedSize
        : item.size;

    const hasDiscount = product.originalPrice && product.originalPrice > product.price;
    const origPriceFormatted = hasDiscount ? product.originalPrice.toLocaleString('vi-VN') : '';
    const discountPercent = hasDiscount ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
    const categoryTag = formatCategoryTag(
        product.category || item.category,
        product.id
    );

    const colorsHtml = product.colors.map((c, idx) => {
        const isSelected = idx === currentColorIdx;
        const ring = isSelected ? 'ring-2 ring-slate-900 ring-offset-2' : 'border-slate-300';
        return `<div class="p-1 shrink-0 flex items-center justify-center">
            <button onclick="selectQuickEditColor(${idx})" class="w-8 h-8 rounded-full border ${ring} transition cursor-pointer block" style="background-color: ${c.hex || '#000'};" title="${c.name}"></button>
        </div>`;
    }).join('');

    const defaultSizes = [{ name: 'S', stock: 50 }, { name: 'M', stock: 15 }, { name: 'L', stock: 0 }, { name: 'XL', stock: 30 }, { name: 'XXL', stock: 40 }];
    const availableSizes = activeColor.sizes || defaultSizes;

    const selectedSizeObj = availableSizes.find(s => s.name === activeSize);
    let stockBadgeHtml = '';
    let isBtnDisabled = false;

    if (selectedSizeObj) {
        const isOutOfStock = selectedSizeObj.outOfStock || selectedSizeObj.stock === 0;
        const maxStock = selectedSizeObj.stock !== undefined ? selectedSizeObj.stock : (isOutOfStock ? 0 : 50);

        if (isOutOfStock || maxStock === 0) {
            stockBadgeHtml = `<span class="text-red-600 font-bold text-sm sm:text-base">Hết hàng</span>`;
            isBtnDisabled = true;
        } else if (item.quantity > maxStock) {
            stockBadgeHtml = `<span class="text-red-600 font-bold text-sm sm:text-base">Không đủ tồn kho (Còn ${maxStock})</span>`;
            isBtnDisabled = true;
        } else if (maxStock < 20) {
            stockBadgeHtml = `<span class="text-amber-600 font-bold text-sm sm:text-base">Sắp hết hàng</span>`;
            isBtnDisabled = false;
        } else {
            stockBadgeHtml = `<span class="text-emerald-600 font-bold text-sm sm:text-base"></span>`;
            isBtnDisabled = false;
        }
    }

    const btnClass = !isBtnDisabled
        ? "bg-[#222222] text-white hover:bg-black cursor-pointer font-bold"
        : "bg-[#cccccc] text-white cursor-not-allowed font-bold";

    const sizesHtml = availableSizes.map(s => {
        const isSelected = activeSize === s.name;
        const isOutOfStock = s.outOfStock || s.stock === 0;

        let style = '';
        if (isSelected) {
            style = 'bg-[#222222] text-white border-[#222222] font-bold';
        } else if (isOutOfStock) {
            style = 'bg-slate-50 text-slate-300 border-slate-200 font-normal';
        } else {
            style = 'bg-white text-slate-800 border-slate-200 hover:border-slate-400 font-medium';
        }

        return `<button onclick="selectQuickEditSize('${s.name}')" class="font-tech w-11 h-11 border text-sm sm:text-base transition flex items-center justify-center cursor-pointer ${style}">${s.name}</button>`;
    }).join('');

    container.innerHTML = `
      <div class="bg-white w-full h-full flex flex-col justify-between overflow-hidden">
         <div class="flex-1 overflow-y-auto custom-scroll">
              <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100 relative sticky top-0 bg-white z-10">
                  <button onclick="closeQuickEditDrawer()" class="text-slate-800 hover:text-black font-bold text-xl cursor-pointer p-1 z-10">
                      <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/>
                      </svg>
                  </button>
                  <h3 class="font-tech font-bold text-xl text-slate-900 absolute inset-0 flex items-center justify-center pointer-events-none">ĐIỀU CHỈNH SẢN PHẨM</h3>
                  <button onclick="closeQuickEditDrawer()" class="text-slate-600 hover:text-black font-bold text-3xl cursor-pointer p-1 z-10">&times;</button>
              </div>

              <div class="p-5 space-y-5">
                  <div class="flex gap-4 items-start">
                      <div class="w-40 sm:w-72 aspect-[3/4] bg-[#f8f8f8] rounded-sm overflow-hidden shrink-0 flex items-center justify-center p-0">
                          <img src="${resolveAssetUrl(activeColor.images[0])}" class="w-full h-full object-cover">
                      </div>

                      <div class="space-y-1 flex-1 min-w-0">
                          <span class="font-tech bg-[#f0f0f0] text-slate-600 px-1.5 py-0.5 text-[13px] font-medium inline-block">${categoryTag}</span>
                          <h4 class="font-semibold text-base sm:text-xl text-slate-900 leading-snug line-clamp-2">${product.name}</h4>
                          <p class="font-tech text-slate-400 text-[13px]">SKU: ${typeof formatProductCode === 'function' ? formatProductCode(product.id, product.category) : product.id}</p>

                          ${hasDiscount ? `
                          <div class="flex items-baseline gap-2 pt-1">
                              <span class="price text-slate-400 line-through text-sm sm:text-base">${origPriceFormatted} đ</span>
                              <span class="font-tech bg-slate-100 text-slate-600 px-1 py-0.2 font-medium text-[13px]">-${discountPercent}%</span>
                          </div>
                          ` : ''}
                          <p class="price text-base sm:text-lg font-medium text-slate-900">${product.price.toLocaleString('vi-VN')} đ</p>
                      </div>
                  </div>

                  <div class="pt-2">
                      <span class="text-base sm:text-lg font-medium text-slate-700">Màu sắc: <strong class="text-slate-900 font-semibold text-sm sm:text-lg">${activeColor.name}</strong></span>
                      <div class="flex gap-1.5 pt-2 items-center overflow-x-auto no-scrollbar">${colorsHtml}</div>
                  </div>

                  <div class="pt-2">
                      <div class="flex items-center gap-2 mb-2">
                          <span class="text-base sm:text-lg font-medium text-slate-700">Kích cỡ:</span>
                          ${activeSize ? `<strong class="text-slate-900 font-semibold text-sm sm:text-lg">${activeSize}</strong>` : ''}
                          ${stockBadgeHtml}
                      </div>
                      <div class="flex gap-2.5 pt-1 flex-wrap">${sizesHtml}</div>
                  </div>
              </div>
          </div>

          <div class="p-4 sm:p-6 border-t border-slate-100 bg-white shrink-0">
              <button onclick="saveQuickEdit()" ${isBtnDisabled ? 'disabled' : ''} class="font-tech w-full py-3.5 text-md sm:text-xl uppercase tracking-wider transition text-center block ${btnClass}">
                  Cập nhật giỏ hàng
              </button>
          </div>
      </div>
  `;
}

function closeQuickEditDrawer() {
    const overlay = document.getElementById('quick-edit-overlay');
    const panel = document.getElementById('quick-edit-panel');
    const drawer = document.getElementById('quick-edit-drawer');
    if (overlay && panel && drawer) {
        overlay.classList.add('opacity-0');
        panel.classList.add('translate-x-full');
        setTimeout(() => drawer.classList.add('hidden'), 300);
    }
}

function saveQuickEdit() {
    if (editingCartItemIndex !== null && cartItems[editingCartItemIndex]) {
        const item = cartItems[editingCartItemIndex];
        const p = findProductAnywhere(item.productId);
        if (p) {
            const activeColor = p.colors[quickEditColorIdx] || p.colors[0];
            item.colorName = activeColor.name;
            item.image = activeColor.images[0];
            item.size = quickEditSelectedSize;
        }
    }
    closeQuickEditDrawer();
    updateCartBadge();
    renderCartModalContent();
    openCartModal();
}

function openProductDrawerFromCart(productId, colorName, category) {
    const cat = (category || 'inside').toLowerCase();
    const pCode = formatProductCode(productId, cat);

    let colorIdx = 0;
    const p = (typeof originalProducts !== 'undefined') ? originalProducts.find(x => x.id === productId) : null;
    if (p) {
        colorIdx = p.colors.findIndex(c => c.name === colorName);
        if (colorIdx === -1) colorIdx = 0;
    }

    const cCode = formatColorCode(colorIdx, cat);

    // Đánh dấu cờ để khi sang trang product.html, giỏ hàng sẽ tự động bật mở lại
    sessionStorage.setItem('auto_open_cart', 'true');

    const isInSubFolder = window.location.pathname.includes('/INSIDE/') ||
        window.location.pathname.includes('/SOCK/') ||
        window.location.pathname.includes('/TSHIRT/') ||
        window.location.pathname.includes('/PRODUCT/') ||
        window.location.pathname.includes('/inside/') ||
        window.location.pathname.includes('/sock/') ||
        window.location.pathname.includes('/tshirt/') ||
        window.location.pathname.includes('/product/');

    const prefix = isInSubFolder ? '../' : './';
    window.location.href = prefix + `PRODUCT/product.html?product=${encodeURIComponent(pCode)}&color=${encodeURIComponent(cCode)}`;
}

// Lắng nghe sự kiện nạp xong trang
document.addEventListener('DOMContentLoaded', () => {
    ensureAllProductsLoaded().then(() => {
        if (typeof renderCartModalContent === 'function' && cartItems.length > 0) {
            renderCartModalContent();
        }
    });

    if (sessionStorage.getItem('auto_open_cart') === 'true') {
        sessionStorage.removeItem('auto_open_cart');
        if (typeof openCartModal === 'function') {
            openCartModal();
        }
    }

    attachQuickAddHoverEvents();
    loadVouchersData();
});

// --- ĐỒNG NHẤT HEADER MÃ ƯU ĐÃI & NÚT ÁP DỤNG VỚI CÁC NÚT CHÍNH (THANH TOÁN / CẬP NHẬT GIỎ HÀNG) ---
function unifyVoucherFormUI() {
    const voucherDrawer = document.getElementById('voucher-drawer'); // index.html
    const voucherModal = document.getElementById('voucher-modal');   // checkout.html
    const cartPanel = document.getElementById('cart-panel');         // Khung giỏ hàng làm chuẩn chiều rộng PC

    // 1. Áp dụng đồng nhất font Montserrat
    [voucherDrawer, voucherModal].filter(Boolean).forEach(root => {
        root.classList.add('voucher-scoped-font');
    });

    // Đo chiều rộng thực tế của khung giỏ hàng trên PC
    let desktopCartWidth = 560;
    if (cartPanel) {
        const rectWidth = cartPanel.getBoundingClientRect().width;
        if (rectWidth > 400) {
            desktopCartWidth = Math.round(rectWidth);
        }
    }

    // 2. Đồng bộ kích thước khung ngoài (Mobile full-screen, PC khớp chiều rộng giỏ hàng)
    if (voucherDrawer) {
        const panel = voucherDrawer.querySelector('#voucher-panel') || voucherDrawer.lastElementChild;
        if (panel) {
            panel.classList.remove('w-[90%]', 'w-[92%]', 'w-[95%]', 'max-w-sm', 'max-w-md', 'max-w-lg', 'sm:w-[460px]', 'sm:w-[480px]', 'sm:w-[500px]');
            panel.classList.add('w-full', 'max-w-none', 'h-full');

            if (window.innerWidth >= 640) {
                panel.style.width = `${desktopCartWidth}px`;
                panel.style.maxWidth = '100vw';
            } else {
                panel.style.width = '';
                panel.style.maxWidth = '';
            }
        }
    }

    if (voucherModal) {
        voucherModal.classList.remove('p-3', 'p-4', 'p-5', 'p-6');
        voucherModal.classList.add('p-0', 'sm:p-4');

        const panel = voucherModal.querySelector('#voucher-panel') || voucherModal.firstElementChild;
        if (panel) {
            panel.classList.remove(
                'w-[90%]', 'w-[92%]', 'w-[95%]',
                'max-w-sm', 'max-w-md', 'max-w-lg', 'max-w-xl', 'max-w-2xl',
                'sm:max-w-md', 'sm:max-w-lg', 'sm:max-w-xl',
                'max-h-[85vh]', 'max-h-[90vh]', 'rounded-lg', 'rounded-xl', 'rounded-2xl'
            );
            panel.classList.add(
                'w-full', 'h-full', 'max-w-none', 'max-h-none',
                'sm:h-auto', 'sm:max-h-[88vh]',
                'rounded-none', 'flex', 'flex-col'
            );

            if (window.innerWidth >= 640) {
                panel.style.width = `${desktopCartWidth}px`;
                panel.style.maxWidth = 'calc(100vw - 2rem)';
            } else {
                panel.style.width = '';
                panel.style.maxWidth = '';
            }
        }
    }

    // 3. Chuẩn hóa Header, Input và Nút Áp dụng cho cả 2 bên
    [voucherDrawer, voucherModal].filter(Boolean).forEach(root => {
        const panel = root.querySelector('#voucher-panel') || root.firstElementChild;
        if (!panel) return;

        // A. ĐỒNG NHẤT TUYỆT ĐỐI CẤU TRÚC & KÍCH THƯỚC HEADER "← MÃ ƯU ĐÃI" VÀ NÚT ĐÓNG "×"
        const header = panel.firstElementChild;
        if (header) {
            // Lấy đúng hàm đóng của từng trang (closeVoucherDrawer cho index, closeVoucherModal cho checkout)
            const closeAction = root.id === 'voucher-modal' ? 'closeVoucherModal()' : 'closeVoucherDrawer()';

            header.className = "w-full h-14 sm:h-16 flex items-center justify-between px-4 sm:px-6 border-b border-slate-100 bg-white shrink-0 select-none";
            header.innerHTML = `
                <button type="button" onclick="${closeAction}" class="flex items-center gap-2.5 text-slate-900 hover:text-black cursor-pointer p-0 bg-transparent border-0">
                    <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/>
                    </svg>
                    <span class="font-extrabold text-base sm:text-xl uppercase tracking-wider text-slate-900 leading-none">MÃ ƯU ĐÃI</span>
                </button>
                <button type="button" onclick="${closeAction}" class="w-8 h-8 flex items-center justify-center text-slate-600 hover:text-black font-light text-2xl sm:text-3xl leading-none cursor-pointer bg-transparent border-0" title="Đóng">&times;</button>
            `;
        }

        // B. ĐỒNG NHẤT CỤM INPUT NHẬP MÃ & NÚT ÁP DỤNG PHÍA TRÊN
        const inputEl = panel.querySelector('#manual-voucher-input, #voucher-modal-input');
        if (inputEl) {
            const inputRow = inputEl.parentElement;
            if (inputRow) {
                if (inputRow.parentElement && inputRow.parentElement !== panel) {
                    inputRow.parentElement.className = "w-full bg-white border-b border-slate-100 shrink-0";
                }
                inputRow.className = "w-full flex items-stretch gap-2 px-4 py-3 sm:px-6 sm:py-4 bg-white";
            }

            inputEl.className = "flex-1 min-w-0 h-11 sm:h-12 px-3.5 sm:px-4 border border-slate-300 focus:border-slate-950 focus:outline-none text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-900 placeholder:text-slate-400 placeholder:font-medium rounded-none bg-white";

            const topApplyBtn = inputRow?.querySelector('button');
            if (topApplyBtn) {
                const hasText = inputEl.value.trim().length > 0;
                topApplyBtn.className = `h-11 sm:h-12 px-5 sm:px-6 font-bold text-xs sm:text-sm uppercase tracking-wider transition shrink-0 flex items-center justify-center rounded-none ${hasText
                    ? 'bg-[#222222] text-white hover:bg-black cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`;
            }
        }

        // C. ĐỒNG NHẤT TUYỆT ĐỐI VÙNG DANH SÁCH THẺ VOUCHER & KHOẢNG TRỐNG TRÊN "1. VOUCHER VẬN CHUYỂN"
        const listContainer = panel.querySelector('#voucher-list-container');
        if (listContainer) {
            const scrollWrapper = listContainer.parentElement === panel ? listContainer : listContainer.parentElement;
            if (scrollWrapper && scrollWrapper !== listContainer) {
                // Reset toàn bộ padding/margin của khung bọc ngoài để không cộng dồn khoảng trống
                scrollWrapper.className = "flex-1 overflow-y-auto px-4 pt-4 pb-2 sm:px-6 sm:pt-5 sm:pb-3 bg-white";
                listContainer.className = "w-full m-0 p-0";
            } else {
                // Trường hợp #voucher-list-container là con trực tiếp của #voucher-panel
                listContainer.className = "flex-1 overflow-y-auto px-4 pt-4 pb-2 sm:px-6 sm:pt-5 sm:pb-3 bg-white";
            }
        }

        // D. ĐỒNG NHẤT NÚT "ÁP DỤNG" DƯỚI ĐÁY Y HỆT NÚT "THANH TOÁN" / "CẬP NHẬT GIỎ HÀNG" / "BẮT ĐẦU MUA SẮM"
        const allButtons = Array.from(panel.querySelectorAll('button'));
        const bottomApplyBtn = allButtons.reverse().find(btn => {
            const text = btn.innerText.trim().toUpperCase();
            return text === 'ÁP DỤNG' && !btn.closest('#voucher-list-container') && btn !== inputEl?.parentElement?.querySelector('button');
        });

        if (bottomApplyBtn) {
            const footerWrapper = bottomApplyBtn.parentElement;
            if (footerWrapper) {
                footerWrapper.className = "w-full p-4 sm:p-6 border-t border-slate-100 bg-white shrink-0";
            }
            // Khớp 100% class của nút Thanh toán, Cập nhật giỏ hàng, Bắt đầu mua sắm
            bottomApplyBtn.className = "w-full py-3.5 bg-[#222222] text-white font-bold text-md sm:text-xl uppercase tracking-wider hover:bg-black transition text-center block cursor-pointer rounded-none";
        }
    });
}

document.addEventListener('DOMContentLoaded', unifyVoucherFormUI);
window.addEventListener('resize', unifyVoucherFormUI);