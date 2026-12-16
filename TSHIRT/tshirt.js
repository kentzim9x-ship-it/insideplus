let visualFilterCategories = [];
let activeVisualFilter = "ALL";
let originalProducts = [];
let currentFilteredProducts = [];
let currentFilterETag = null;

const GOOGLE_SHEET_API_URL = 'https://script.google.com/macros/s/AKfycbxECsm7sqwkmmxcyt1Arw553FCOvjBaj8oqJxL-k6DLMUjklgyG736xCcV8SwRQd3nw/exec?sheet=TSHIRT';

// --- Cấu hình Phân trang / Infinite Scroll ---
let currentPage = 1;
const PAGE_SIZE = 12;
let isLoadingProducts = false;
let catalogIntersectionObserver = null;

function parseJsonSafe(val, fallback) {
    if (typeof val !== 'string') return val || fallback;
    try {
        return JSON.parse(val);
    } catch (e) {
        return fallback;
    }
}

// URL API Google Apps Script dự phòng (Thay URL thực tế của bạn vào đây)
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxECsm7sqwkmmxcyt1Arw553FCOvjBaj8oqJxL-k6DLMUjklgyG736xCcV8SwRQd3nw/exec?sheet=CATEGORIES_TSHIRT";

function loadVisualFilterCategories() {
    const filterJsonUrl = '../data/categories_tshirt.json';
    const sheetName = 'CATEGORIES_TSHIRT';

    return fetch(filterJsonUrl)
        .then(response => {
            if (!response.ok) {
                throw new Error('Không tìm thấy file JSON tĩnh trên GitHub, chuyển sang dùng Google Sheet');
            }
            currentFilterETag = response.headers.get('ETag') || response.headers.get('Last-Modified');
            return response.json();
        })
        .then(data => {
            if (Array.isArray(data)) {
                visualFilterCategories = data.map(item => {
                    const rawId = (item.id || item.ID || 'ALL').toString().trim().toUpperCase();
                    const rawTypeLabel = (item.type || item.TYPE || '').toString().trim();
                    const rawStyleValue = (item.styleValue || item.stylevalue || item.STYLEVALUE || rawTypeLabel || rawId).toString().trim();

                    let rawImg = (item.image || item.IMAGE || item.img || '').toString().trim();
                    if (rawImg.startsWith('[') && rawImg.endsWith(']')) {
                        rawImg = rawImg.slice(1, -1).trim();
                    }
                    const resolvedImg = typeof resolveAssetUrl === 'function'
                        ? resolveAssetUrl(rawImg)
                        : (rawImg && !/^https?:\/\//i.test(rawImg) ? '../' + rawImg.replace(/^(\.\/|\.\.\/)+/, '') : rawImg);

                    return {
                        id: rawId,
                        typeLabel: rawTypeLabel,
                        styleValue: rawStyleValue,
                        image: resolvedImg
                    };
                });

                if (typeof renderVisualFilterBar === 'function') {
                    renderVisualFilterBar();
                }
            }
            return visualFilterCategories;
        })
        .catch(error => {
            console.warn(error.message);

            return fetch(APPS_SCRIPT_URL)
                .then(res => {
                    if (!res.ok) throw new Error('Không thể tải dữ liệu từ Google Sheet API');
                    return res.json();
                })
                .then(fallbackData => {
                    if (Array.isArray(fallbackData)) {
                        visualFilterCategories = fallbackData.map(item => {
                            const rawId = (item.id || item.ID || 'ALL').toString().trim().toUpperCase();
                            const rawTypeLabel = (item.type || item.TYPE || '').toString().trim();
                            const rawStyleValue = (item.styleValue || item.stylevalue || item.STYLEVALUE || rawTypeLabel || rawId).toString().trim();

                            let rawImg = (item.image || item.IMAGE || item.img || '').toString().trim();
                            if (rawImg.startsWith('[') && rawImg.endsWith(']')) {
                                rawImg = rawImg.slice(1, -1).trim();
                            }
                            const resolvedImg = typeof resolveAssetUrl === 'function'
                                ? resolveAssetUrl(rawImg)
                                : (rawImg && !/^https?:\/\//i.test(rawImg) ? '../' + rawImg.replace(/^(\.\/|\.\.\/)+/, '') : rawImg);

                            return {
                                id: rawId,
                                typeLabel: rawTypeLabel,
                                styleValue: rawStyleValue,
                                image: resolvedImg
                            };
                        });

                        if (typeof renderVisualFilterBar === 'function') {
                            renderVisualFilterBar();
                        }
                    }
                    return visualFilterCategories;
                })
                .catch(apiError => {
                    console.error('Lỗi nạp dữ liệu cả 2 nguồn (JSON tĩnh & Google Sheet):', apiError);
                });
        });
}

// Hàm kiểm tra ngầm xem GitHub Actions đã đẩy file JSON tĩnh mới lên chưa
function checkFilterUpdatesSilently(jsonUrl) {
    // Chỉ gửi HEAD request ngầm (siêu nhẹ, không tải lại nội dung file)
    fetch(jsonUrl, { method: 'HEAD', cache: 'no-cache' })
        .then(response => {
            if (!response.ok) return;

            const newETag = response.headers.get('ETag') || response.headers.get('Last-Modified');

            // So sánh ETag: Nếu khác ETag cũ -> GitHub Actions đã cập nhật JSON mới trên server!
            if (newETag && currentFilterETag && newETag !== currentFilterETag) {
                console.log('Phát hiện dữ liệu Filter mới từ Google Sheet. Đang cập nhật...');
                currentFilterETag = newETag;

                // Âm thầm tải file JSON mới về
                fetch(jsonUrl, { cache: 'no-cache' })
                    .then(res => res.json())
                    .then(newData => {
                        // So sánh dữ liệu thực tế: Nếu thực sự khác mảng hiện tại mới tiến hành render lại
                        if (JSON.stringify(visualFilterCategories) !== JSON.stringify(newData)) {
                            visualFilterCategories = newData;
                            if (typeof renderVisualFilterBar === 'function') {
                                renderVisualFilterBar();
                            }
                        }
                    });
            }
        })
        .catch(() => {
            // Lỗi mạng ngầm thì bỏ qua, hoàn toàn không làm giật lag giao diện người dùng
        });
}

let currentJsonETag = null;
let colorsDictionary = {}; // Lưu trữ bảng tra cứu màu: { "xam": { name: "Xám", hex: "#808080" } }

// Hàm tải dữ liệu bảng màu từ file JSON tĩnh (ưu tiên) hoặc trực tiếp từ Google Apps Script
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

function processRawProductsData(data) {
    return (Array.isArray(data) ? data : []).map((item, index) => {
        let colors = [];
        if (item.colorsJSON) {
            colors = parseJsonSafe(item.colorsJSON, []);
        } else if (item.colors) {
            colors = parseJsonSafe(item.colors, []);
        }

        colors = colors.map(c => {
            const colorId = String(c.id || '').trim().toLowerCase();
            const mappedColor = colorsDictionary[colorId] || {};

            return {
                ...c,
                id: colorId,
                name: mappedColor.name || c.name || 'Màu sắc',
                hex: mappedColor.hex || c.hex || '#cccccc',
                images: (c.images || []).map(img => {
                    const clean = String(img).replace(/^["']|["']$/g, '').trim();
                    return typeof resolveAssetUrl === 'function'
                        ? resolveAssetUrl(clean)
                        : (clean && !/^https?:\/\//i.test(clean) ? '../' + clean.replace(/^(\.\/|\.\.\/|\/)+/, '') : clean);
                })
            };
        });

        let introImages = parseJsonSafe(item.introImages, []);
        introImages = introImages.map(img => {
            const clean = String(img).replace(/^["']|["']$/g, '').trim();
            return typeof resolveAssetUrl === 'function'
                ? resolveAssetUrl(clean)
                : (clean && !/^https?:\/\//i.test(clean) ? '../' + clean.replace(/^(\.\/|\.\.\/|\/)+/, '') : clean);
        });

        let usageGuideText = parseJsonSafe(item.usageGuideText, []);

        const rawPrice = item.price ?? item.PRICE ?? 0;
        const rawOrigPrice = item.originalPrice ?? item.originalprice ?? item.ORIGINALPRICE ?? item.original_price ?? 0;

        const cleanPrice = Number(String(rawPrice).replace(/[^0-9]/g, '')) || 0;
        const cleanOrigPrice = Number(String(rawOrigPrice).replace(/[^0-9]/g, '')) || 0;

        return {
            ...item,
            id: String(item.id || item.ID || item.productId || `SP_${index}`).trim(),
            price: cleanPrice,
            originalPrice: cleanOrigPrice,
            colors: colors,
            introImages: introImages,
            usageGuideText: usageGuideText
        };
    });
}

function loadProductsData() {
    const jsonUrl = '../data/products_tshirt.json';

    // Tải song song bảng màu COLORS và danh sách sản phẩm trước khi xử lý dữ liệu
    return Promise.all([
        loadColorsDictionary(),
        fetch(jsonUrl).then(response => {
            if (!response.ok) throw new Error('Không thể tải file JSON tĩnh');
            currentJsonETag = response.headers.get('ETag') || response.headers.get('Last-Modified');
            return response.json();
        })
    ])
        .then(([_, data]) => {
            originalProducts = processRawProductsData(data);
            currentFilteredProducts = [...originalProducts];

            renderVisualFilterBar();
            renderDynamicFilterOptions();
            renderCatalog(originalProducts);
            if (typeof updateCartBadge === 'function') updateCartBadge();

            checkStaticJsonUpdatesSilently(jsonUrl);

            return originalProducts;
        })
        .catch(error => {
            console.error('Lỗi tải dữ liệu sản phẩm INSIDE:', error);
        });
}

// Hàm kiểm tra ngầm xem GitHub Actions đã đẩy file JSON tĩnh mới lên chưa
function checkStaticJsonUpdatesSilently(jsonUrl) {
    // Chỉ gửi HEAD request ngầm (rất nhẹ, không tải lại toàn bộ nội dung file)
    fetch(jsonUrl, { method: 'HEAD', cache: 'no-cache' })
        .then(response => {
            if (!response.ok) return;

            const newETag = response.headers.get('ETag') || response.headers.get('Last-Modified');

            // So sánh: Nếu có ETag và ETag mới KHÁC ETag cũ -> GitHub Actions đã cập nhật JSON mới!
            if (newETag && currentJsonETag && newETag !== currentJsonETag) {
                console.log('Phát hiện dữ liệu JSON tĩnh mới từ GitHub Actions. Đang âm thầm cập nhật...');
                currentJsonETag = newETag;

                // Tải file JSON mới và cập nhật lại giao diện
                fetch(jsonUrl, { cache: 'no-cache' })
                    .then(res => res.json())
                    .then(newData => {
                        const freshProducts = processRawProductsData(newData);

                        // Kiểm tra nếu nội dung sản phẩm thực sự thay đổi mới render lại
                        if (JSON.stringify(originalProducts) !== JSON.stringify(freshProducts)) {
                            originalProducts = freshProducts;
                            currentFilteredProducts = [...originalProducts];

                            // Cập nhật giao diện nhẹ nhàng
                            renderCatalog(originalProducts);
                        }
                    });
            }
        })
        .catch(err => {
            // Lỗi mạng ngầm thì bỏ qua, không ảnh hưởng trải nghiệm người dùng
        });
}

function changeQuantity(delta) {
    currentQuantity = Math.max(1, currentQuantity + delta);
    const qtyEl = document.getElementById('current-quantity-display');
    if (qtyEl) qtyEl.innerText = currentQuantity;
}

function getCategoryPageUrl(category) {
    const cleanCat = String(category || '').trim().toLowerCase();
    if (cleanCat === 'sock') return '../SOCK/sock.html';
    if (cleanCat === 'tshirt') return 'tshirt.html';
    return '../INSIDE/inside.html';
}

function getColorPrefix(category) {
    const cleanCat = String(category || '').trim().toLowerCase();
    if (cleanCat === 'sock') return 'CS';
    if (cleanCat === 'tshirt') return 'CT';
    return 'CI';
}

function formatProductCode(productId, category) {
    return String(productId || '').toUpperCase();
}

function formatColorCode(colorIdx, category) {
    const prefix = getColorPrefix(category);
    const num = (typeof colorIdx === 'number' ? colorIdx : 0) + 1;
    return prefix + String(num).padStart(2, '0');
}

function addProductToViewed(product) {
    let viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    viewed = viewed.filter(p => p.id !== product.id);
    viewed.unshift({
        id: product.id,
        name: product.name,
        price: product.price,
        originalPrice: product.originalPrice,
        category: product.category,
        pageUrl: getCategoryPageUrl(product.category),
        images: product.colors && product.colors[0] ? product.colors[0].images : [],
        colors: product.colors
    });
    if (viewed.length > 8) {
        viewed = viewed.slice(0, 8);
    }
    localStorage.setItem('viewed_products', JSON.stringify(viewed));
}

// HÀM TỰ ĐỘNG TỔNG HỢP VÀ RENDER TOÀN BỘ BỘ LỌC TỪ DỮ LIỆU SẢN PHẨM
function renderDynamicFilterOptions() {
    const styleContainer = document.getElementById('style-content');
    const sizeContainer = document.getElementById('size-content');
    const colorContainer = document.getElementById('color-content');

    if (!styleContainer || !sizeContainer || !colorContainer) return;

    // Sử dụng Set/Map để gom các giá trị duy nhất (không trùng lặp)
    const uniqueStyles = new Set();
    const uniqueSizes = new Set();
    const uniqueColorsMap = new Map(); // Key: hex (lowercase), Value: name

    // Duyệt qua toàn bộ sản phẩm đang có từ JSON
    originalProducts.forEach(product => {
        // 1. Gom kiểu dáng (Kiểu dáng được lưu ở trường product.style)
        if (product.style) {
            uniqueStyles.add(product.style);
        }

        // 2. Gom Màu sắc và Kích cỡ từ danh sách màu
        if (Array.isArray(product.colors)) {
            product.colors.forEach(colorObj => {
                if (colorObj.hex) {
                    const cleanHex = colorObj.hex.trim().toLowerCase();
                    if (!uniqueColorsMap.has(cleanHex)) {
                        uniqueColorsMap.set(cleanHex, colorObj.name || 'Màu sắc');
                    }
                }

                // Gom kích cỡ từ danh sách sizes của từng màu
                if (Array.isArray(colorObj.sizes)) {
                    colorObj.sizes.forEach(sizeObj => {
                        if (sizeObj.name) {
                            uniqueSizes.add(sizeObj.name.trim().toUpperCase());
                        }
                    });
                }
            });
        }
    });

    // --- 1. RENDER KIỂU DÁNG ---
    if (uniqueStyles.size > 0) {
        styleContainer.innerHTML = Array.from(uniqueStyles).map(style => {
            const matchedCat = visualFilterCategories.find(
                c => c.id === String(style).trim().toUpperCase()
            );
            const displayLabel = (matchedCat && matchedCat.styleValue) ? matchedCat.styleValue : style;

            return `
            <label class="flex items-center text-sm sm:text-base font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" onchange="onFilterChange()" name="filter-style" value="${style}" class="mr-2">
                ${displayLabel}
            </label>
        `;
        }).join('');
    } else {
        styleContainer.innerHTML = '<span class="text-sm sm:text-base text-slate-400">Không có kiểu dáng</span>';
    }

    const standardSizeOrder = ['S', 'M', 'L', 'XL', '2XL', 'XXL', '3XL', 'FREE'];
    const sortedSizes = Array.from(uniqueSizes).sort((a, b) => {
        let idxA = standardSizeOrder.indexOf(a);
        let idxB = standardSizeOrder.indexOf(b);
        if (idxA === -1) idxA = 99;
        if (idxB === -1) idxB = 99;
        return idxA - idxB;
    });

    if (sortedSizes.length > 0) {
        sizeContainer.innerHTML = sortedSizes.map(size => `
            <button onclick="toggleSizeSelect(this)" data-val="${size}"
                class="font-tech filter-size-btn border border-slate-300 py-2 text-center text-sm font-semibold hover:border-slate-900 transition">
                ${size}
            </button>
        `).join('');
    } else {
        sizeContainer.innerHTML = '<span class="text-sm sm:text-base text-slate-400 col-span-4">Không có kích cỡ</span>';
    }

    if (uniqueColorsMap.size > 0) {
        colorContainer.innerHTML = Array.from(uniqueColorsMap.entries()).map(([hex, name]) => `
            <button onclick="toggleColorSelect(this)" data-val="${hex}"
                class="filter-color-btn w-8 h-8 rounded-full border-2 border-slate-300 transition"
                style="background-color: ${hex};" title="${name}">
            </button>
        `).join('');
    } else {
        colorContainer.innerHTML = '<span class="text-sm sm:text-base text-slate-400">Không có màu sắc</span>';
    }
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

        const colorsDots = (p.colors || []).map((c, cIdx) => {
            const isColorOutOfStock = checkColorOutOfStock(c);
            const strikeClass = isColorOutOfStock ? 'color-out-of-stock' : '';

            return `<button onclick="event.stopPropagation(); changeRecentThumbColor('${p.id}', ${cIdx})" class="w-5 h-5 relative rounded-full border border-slate-300 transition-all ${strikeClass}" style="background-color: ${c.hex};" title="${c.name}"></button>`;
        }).join('');

        return `<div class="flex-none w-[calc(50%-12px)] lg:w-[calc(25%-18px)] group cursor-pointer" onclick="navigateToProduct('${p.id}', '${p.category || 'sock'}', 0)">
            <div class="relative aspect-[3/4] bg-slate-100 overflow-hidden mb-3">
                <img id="recent-thumb-${p.id}" src="${img1}" loading="lazy" data-img1="${img1}" data-img2="${img2}" 
                onmouseenter="this.src=this.getAttribute('data-img2'); this.classList.add('scale-105');" 
                onmouseleave="this.src=this.getAttribute('data-img1'); this.classList.remove('scale-105');" 
                class="w-full h-full object-cover transition-transform duration-500 ease-out">
            </div>
            
            <div class="flex items-center gap-2 mb-2 flex-wrap">${colorsDots}</div>
            
            <h4 class="font-bold text-slate-900 text-sm sm:text-base uppercase tracking-tight line-clamp-1 mb-1">${p.name}</h4>
            
            <div class="flex items-center gap-2">
                <span class="text-sm sm:text-base font-bold text-slate-900">${p.price.toLocaleString('vi-VN')}đ</span>
                ${hasDiscount ? `
                    <span class="text-[11px] text-slate-400 line-through font-normal">${p.originalPrice.toLocaleString('vi-VN')}đ</span>
                    <span class="bg-[#f1f3f9] text-[#556b92] font-semibold text-[11px] px-1.5 py-0.5 rounded-xs">-${discountPercent}%</span>
                ` : ''}
            </div>
        </div>`;
    }).join('');

    setTimeout(updateRecentSliderArrows, 50);
}

function changeRecentThumbColor(id, colorIdx) {
    const viewed = JSON.parse(localStorage.getItem('viewed_products') || '[]');
    const p = viewed.find(item => item.id === id) || originalProducts.find(item => item.id === id);
    if (!p) return;
    const targetColor = p.colors[colorIdx];
    const imgEl = document.getElementById('recent-thumb-' + id);
    if (imgEl && targetColor) {
        const newImg1 = targetColor.images[0];
        const newImg2 = targetColor.images[1] || newImg1;
        imgEl.src = newImg1;
        imgEl.setAttribute('data-img1', newImg1);
        imgEl.setAttribute('data-img2', newImg2);
    }
}

function scrollRecentSlider(direction) {
    const container = document.getElementById('recent-viewed-slider');
    if (!container) return;
    const scrollAmount = container.clientWidth;
    container.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
    setTimeout(updateRecentSliderArrows, 350);
}

function updateRecentSliderArrows() {
    const container = document.getElementById('recent-viewed-slider');
    const prevBtn = document.getElementById('viewed-slider-prev');
    const nextBtn = document.getElementById('viewed-slider-next');
    if (!container || !prevBtn || !nextBtn) return;

    const isScrollable = container.scrollWidth > container.clientWidth;
    if (!isScrollable) {
        prevBtn.disabled = true;
        nextBtn.disabled = true;
        return;
    }
    prevBtn.disabled = container.scrollLeft <= 5;
    nextBtn.disabled = container.scrollLeft + container.clientWidth >= container.scrollWidth - 5;
}

function clearAllBoldActiveStates() {
    document.querySelectorAll('.btn-bold-active, .active-bold').forEach(el => el.classList.remove('btn-bold-active', 'active-bold'));
}

window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
        clearAllBoldActiveStates();
    }
});

function handleMenuBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    toggleMobileNavDrawer();
}

function handleSearchBtnClick(element) {
    clearAllBoldActiveStates();
    if (element) element.classList.add('btn-bold-active');
    openSearchModal();
}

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

function renderVisualFilterBar() {
    const container = document.getElementById('visual-filter-grid');
    if (!container) return;

    container.innerHTML = visualFilterCategories.map(item => {
        // So sánh trạng thái active theo ID (đã chuẩn hóa hoa/thường)
        const isActive = (activeVisualFilter || 'ALL').toString().toUpperCase() === item.id;

        return `<div onclick="selectVisualFilter('${item.id}')" class="visual-filter-card group flex flex-col cursor-pointer ${isActive ? 'visual-card-active' : ''}">
            <div class="w-full aspect-[4/5] bg-slate-100 overflow-hidden relative">
                <img src="${item.image}" loading="lazy" alt="${item.typeLabel}" class="w-full h-full object-cover transition-transform duration-500">
            </div>
            <div class="pt-3.5 pb-1 text-left bg-white">
                <!-- Hiển thị cột type tiếng Việt bên dưới ảnh -->
                <h4 class="visual-card-title text-sm sm:text-base font-bold text-slate-900 tracking-tight transition-colors group-hover:text-black">${item.typeLabel}</h4>
            </div>
        </div>`;
    }).join('');

    setTimeout(checkFilterSliderArrows, 100);
}

function scrollFilterSlider(direction) {
    const container = document.getElementById('visual-filter-grid');
    if (!container) return;
    const scrollAmount = container.clientWidth * 0.75;
    container.scrollBy({ left: direction === 'left' ? -scrollAmount : scrollAmount, behavior: 'smooth' });
    setTimeout(checkFilterSliderArrows, 350);
}

function checkFilterSliderArrows() {
    const container = document.getElementById('visual-filter-grid');
    const prevBtn = document.getElementById('slider-prev-btn');
    const nextBtn = document.getElementById('slider-next-btn');

    if (!container || !prevBtn || !nextBtn) return;

    if (window.innerWidth >= 1024) {
        const isScrollable = container.scrollWidth > container.clientWidth;
        if (isScrollable) {
            nextBtn.classList.toggle('hidden', container.scrollLeft + container.clientWidth >= container.scrollWidth - 5);
            prevBtn.classList.toggle('hidden', container.scrollLeft <= 5);
        } else {
            prevBtn.classList.add('hidden');
            nextBtn.classList.add('hidden');
        }
    } else {
        prevBtn.classList.add('hidden');
        nextBtn.classList.add('hidden');
    }
}

function selectVisualFilter(filterId) {
    // 1. Chuẩn hóa ID được chọn về dạng IN HOA (Ví dụ: 'ALL', 'BRIEF', 'TRUNK')
    const targetId = (filterId || 'ALL').toString().trim().toUpperCase();
    activeVisualFilter = targetId;

    // 2. Tìm danh mục tương ứng để lấy tiêu đề hiển thị
    const catObj = visualFilterCategories.find(c => c.id === targetId);

    const titleHeading = document.getElementById('page-category-title');
    if (titleHeading) {
        if (targetId === 'ALL') {
            titleHeading.innerText = 'TSHIRT (ÁO PHÔNG)';
        } else {
            // Lấy cột type hiển thị tên danh mục tiếng Việt lên tiêu đề
            titleHeading.innerText = catObj ? catObj.typeLabel : ('Áo Phông ' + targetId);
        }
    }

    // 3. Reset các bộ lọc phụ khi chọn 'ALL'
    if (targetId === 'ALL') {
        document.querySelectorAll('#filter-panel input').forEach(el => el.checked = false);
        document.querySelectorAll('.filter-size-btn').forEach(btn => btn.classList.remove('border-slate-900', 'bg-slate-900', 'text-white', 'selected-size'));
        document.querySelectorAll('.filter-color-btn').forEach(btn => btn.classList.remove('ring-2', 'ring-slate-900', 'selected-color'));

        const btnApply = document.getElementById('btn-apply-filter');
        const btnClear = document.getElementById('btn-clear-filter');
        if (btnApply && btnClear) {
            btnApply.disabled = true;
            btnApply.className = "w-full bg-slate-300 text-white py-3 font-bold text-sm sm:text-base uppercase tracking-widest transition cursor-not-allowed";
            btnClear.disabled = true;
            btnClear.className = "w-full bg-white border border-slate-200 text-slate-400 py-3 font-bold text-sm sm:text-base uppercase tracking-widest transition cursor-not-allowed";
        }
        currentFilteredProducts = [...originalProducts];
    } else {
        // 4. Lọc sản phẩm: So sánh UPCASE(filterId) = UPCASE(p.style)
        currentFilteredProducts = originalProducts.filter(p => {
            const productStyle = (p.style || p.category || '').toString().trim().toUpperCase();
            return productStyle === targetId;
        });
    }

    renderVisualFilterBar();
    renderCatalog(currentFilteredProducts);
}

function renderProductCardHTML(p, cIdxActive = 0) {
    const firstColor = p.colors && p.colors[cIdxActive]
        ? p.colors[cIdxActive]
        : (p.colors && p.colors[0] ? p.colors[0] : { images: [''] });

    const img1 = firstColor.images[0] || '';
    const img2 = firstColor.images[1] || img1;

    const hasDiscount = p.originalPrice && p.originalPrice > p.price;
    const discountPercent = hasDiscount ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;

    return `<div class="bg-white p-0 overflow-hidden group cursor-pointer transition" onclick="openProductDrawer('${p.id}', ${cIdxActive})">
        <div class="relative w-full aspect-[3/4] bg-slate-100 overflow-hidden mb-3">
            <img id="thumb-${p.id}" src="${img1}" loading="lazy" data-img1="${img1}" data-img2="${img2}" 
            onmouseenter="this.src=this.getAttribute('data-img2'); this.classList.add('scale-105');" 
            onmouseleave="this.src=this.getAttribute('data-img1'); this.classList.remove('scale-105');" 
            class="w-full h-full object-cover transition-transform duration-500 ease-out transform">
            
            <button onclick="event.stopPropagation(); if(typeof openQuickAddToCartModal==='function') openQuickAddToCartModal('${p.id}')" 
                    class="quick-add-btn-mobile sm:opacity-0 sm:group-hover:opacity-100 absolute bottom-1.5 right-1.5 w-10 h-10 rounded-full bg-white text-slate-800 flex items-center justify-center transition-all duration-200 shadow-md hover:bg-slate-100 z-10 border border-slate-200" 
                    title="Thêm nhanh vào giỏ">
                <svg class="w-5 h-5 stroke-[2]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>
                </svg>
            </button>
        </div>

        <!-- DANH SÁCH MÀU (Có p-1.5 py-1 giúp viền ring-offset tỏa ra không bị xén) -->
        <div class="flex items-center gap-2 px-1.5 py-1 mb-1 flex-wrap" onclick="event.stopPropagation()">
            ${(p.colors || []).map((c, cIdx) => {
        const isColorOutOfStock = (c.sizes && c.sizes.length > 0)
            ? c.sizes.every(s => Boolean(s.outOfStock) || s.stock === 0)
            : false;
        const activeStyle = cIdx === cIdxActive ? 'ring-2 ring-slate-900 ring-offset-2' : '';
        return `<button onclick="changeCatalogThumbColor('${p.id}',${cIdx})" 
        data-color-idx="${cIdx}"
        class="color-btn-${p.id} w-5 sm:w-6 h-5 sm:h-6 rounded-full border border-slate-300 transition-all ${activeStyle} ${isColorOutOfStock ? 'color-out-of-stock' : ''}" 
        style="background-color: ${c.hex};" title="${c.name}"></button>`;
    }).join('')}
        </div>

        <h3 class="font-medium text-slate-900 text-sm sm:text-lg tracking-tight mb-1.5">${p.name}</h3>

        <!-- HIỂN THỊ GIÁ VÀ % NẰM CÙNG HÀNG THẲNG HÀNG -->
        <div class="flex items-center gap-2">
            <span class="price text-sm sm:text-base text-slate-900 font-semibold">${p.price.toLocaleString('vi-VN')}đ</span>
            ${hasDiscount ? `
                <span class="price text-xs sm:text-sm text-slate-400 line-through font-normal">${p.originalPrice.toLocaleString('vi-VN')}đ</span>
                <span class="font-tech bg-[#f1f3f9] text-[#556b92] font-bold text-[11px] sm:text-xs px-1.5 py-0.5 rounded-xs">
                    -${discountPercent}%
                </span>
            ` : ''}
        </div>
    </div>`;
}

function renderCatalog(items, isAppend = false) {
    const grid = document.getElementById('catalog-grid');
    if (!grid) return;

    document.querySelectorAll('.catalog-count-text').forEach(el => el.innerText = items.length + ' sản phẩm');

    if (items.length === 0) {
        grid.innerHTML = '<p class="col-span-full text-center text-sm sm:text-base text-slate-400 py-12 font-bold uppercase tracking-wider">Không tìm thấy sản phẩm phù hợp.</p>';
        return;
    }

    currentPage = 1;
    const initialItems = items.slice(0, PAGE_SIZE);

    // Đã đổi pagedItems thành initialItems
    const htmlContent = initialItems.map(p => {
        return renderProductCardHTML(p, 0);
    }).join('');

    // Đổ nội dung HTML đã render vào grid
    grid.innerHTML = htmlContent;

    let sentinel = document.getElementById('catalog-sentinel');
    if (!sentinel) {
        sentinel = document.createElement('div');
        sentinel.id = 'catalog-sentinel';
        sentinel.className = 'col-span-full h-10 flex items-center justify-center my-4';
        grid.after(sentinel);
    }
    sentinel.innerHTML = items.length > PAGE_SIZE ? '<span class="text-sm sm:text-base text-slate-400 font-bold uppercase tracking-wider">Đang tải thêm...</span>' : '';

    setupInfiniteScroll();

    if (window.lucide) lucide.createIcons();
}

function loadMoreProducts() {
    if (isLoadingProducts) return;
    const startIndex = currentPage * PAGE_SIZE;
    if (startIndex >= currentFilteredProducts.length) {
        const sentinel = document.getElementById('catalog-sentinel');
        if (sentinel) sentinel.innerHTML = '';
        return;
    }

    isLoadingProducts = true;
    const grid = document.getElementById('catalog-grid');
    const sentinel = document.getElementById('catalog-sentinel');
    if (sentinel) sentinel.innerHTML = '<span class="text-sm sm:text-base text-slate-400 font-bold uppercase tracking-wider">Đang tải thêm...</span>';

    setTimeout(() => {
        currentPage++;
        const newItems = currentFilteredProducts.slice(startIndex, currentPage * PAGE_SIZE);
        const tempDiv = document.createElement('div');
        // TRUYỀN THÊM THAM SỐ 0 CHO cIdxActive TẠI ĐÂY LÔ-GÍC TƯƠNG TỰ
        tempDiv.innerHTML = newItems.map(p => renderProductCardHTML(p, 0)).join('');

        while (tempDiv.firstChild) {
            grid.appendChild(tempDiv.firstChild);
        }

        if (currentPage * PAGE_SIZE >= currentFilteredProducts.length) {
            if (sentinel) sentinel.innerHTML = '';
        }

        if (window.lucide) lucide.createIcons();
        isLoadingProducts = false;
    }, 300);
}

function setupInfiniteScroll() {
    if (catalogIntersectionObserver) {
        catalogIntersectionObserver.disconnect();
    }

    const sentinel = document.getElementById('catalog-sentinel');
    if (!sentinel) return;

    catalogIntersectionObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
            loadMoreProducts();
        }
    }, { rootMargin: '200px' });

    catalogIntersectionObserver.observe(sentinel);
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

function changeCatalogThumbColor(id, colorIdx) {
    const p = originalProducts.find(item => item.id === id);
    if (!p) return;

    const targetColor = p.colors[colorIdx];
    const imgEl = document.getElementById('thumb-' + id);

    if (imgEl && targetColor) {
        const newImg1 = targetColor.images[0] || '';
        const newImg2 = targetColor.images[1] || newImg1;
        imgEl.src = newImg1;
        imgEl.setAttribute('data-img1', newImg1);
        imgEl.setAttribute('data-img2', newImg2);
    }

    const colorButtons = document.querySelectorAll(`.color-btn-${id}`);
    colorButtons.forEach(btn => {
        const btnIdx = parseInt(btn.getAttribute('data-color-idx'), 10);
        const colorData = p.colors[btnIdx];
        const isOutOfStock = checkColorOutOfStock(colorData);

        // Đảm bảo class gạch chéo không bị mất khi toggle trạng thái active
        if (isOutOfStock) {
            btn.classList.add('color-out-of-stock');
        } else {
            btn.classList.remove('color-out-of-stock');
        }

        if (btnIdx === colorIdx) {
            btn.classList.add('ring-2', 'ring-slate-900', 'ring-offset-2');
        } else {
            btn.classList.remove('ring-2', 'ring-slate-900', 'ring-offset-2');
        }
    });
}

function setSortOption(type) {
    const dropDesktop = document.getElementById('sort-dropdown-desktop');
    const dropMobile = document.getElementById('sort-dropdown-mobile');
    if (dropDesktop) dropDesktop.classList.add('hidden');
    if (dropMobile) dropMobile.classList.add('hidden');

    if (type === 'price-asc') currentFilteredProducts.sort((a, b) => a.price - b.price);
    else if (type === 'price-desc') currentFilteredProducts.sort((a, b) => b.price - a.price);
    else if (type === 'newest') currentFilteredProducts.sort((a, b) => b.id.localeCompare(a.id));
    renderCatalog(currentFilteredProducts);
}

function toggleSortDropdown(device) {
    const target = device === 'mobile' ? 'sort-dropdown-mobile' : 'sort-dropdown-desktop';
    const drop = document.getElementById(target);
    if (drop) drop.classList.toggle('hidden');
}

function openProductDrawer(id, colorIdx) {
    const p = originalProducts.find(item => String(item.id).trim() === String(id).trim());
    if (!p) return;

    const category = p.category || 'sock';
    const formattedProduct = formatProductCode(p.id, category);
    const formattedColor = formatColorCode(colorIdx || 0, category);

    // Đóng modal tìm kiếm nếu đang mở
    const searchModal = document.getElementById('search-modal');
    if (searchModal && !searchModal.classList.contains('hidden')) {
        closeSearchModal();
    }

    // Chuyển hướng sang file product.html nằm ở thư mục PRODUCT cùng cấp
    window.location.href = `../PRODUCT/product.html?product=${encodeURIComponent(formattedProduct)}&color=${encodeURIComponent(formattedColor)}`;
}

function openFilterDrawer() {
    document.getElementById('filter-drawer').classList.remove('hidden');
    setTimeout(() => {
        document.getElementById('filter-overlay').classList.remove('opacity-0');
        document.getElementById('filter-panel').classList.remove('translate-x-full');
    }, 10);
}

function closeFilterDrawer() {
    document.getElementById('filter-overlay').classList.add('opacity-0');
    document.getElementById('filter-panel').classList.add('translate-x-full');
    setTimeout(() => document.getElementById('filter-drawer').classList.add('hidden'), 300);
}

function toggleFilterAccordion(id) { document.getElementById(id).classList.toggle('hidden'); }

function toggleSizeSelect(btn) { btn.classList.toggle('border-slate-900'); btn.classList.toggle('bg-slate-900'); btn.classList.toggle('text-white'); btn.classList.toggle('selected-size'); onFilterChange(); }

function toggleColorSelect(btn) { btn.classList.toggle('ring-2'); btn.classList.toggle('ring-slate-900'); btn.classList.toggle('selected-color'); onFilterChange(); }

function onFilterChange() {
    const btnApply = document.getElementById('btn-apply-filter');
    const btnClear = document.getElementById('btn-clear-filter');
    btnApply.disabled = false;
    btnApply.classList.remove('bg-slate-300', 'cursor-not-allowed');
    btnApply.classList.add('bg-slate-950');
    btnClear.disabled = false;
    btnClear.classList.remove('text-slate-400', 'cursor-not-allowed');
    btnClear.classList.add('text-slate-700', 'border-slate-900');
}

function applyFilters() {
    const selectedStyles = Array.from(document.querySelectorAll('input[name="filter-style"]:checked')).map(el => el.value);
    const selectedSizes = Array.from(document.querySelectorAll('.filter-size-btn.selected-size')).map(el => el.getAttribute('data-val'));
    const selectedColors = Array.from(document.querySelectorAll('.filter-color-btn.selected-color')).map(el => el.getAttribute('data-val'));

    currentFilteredProducts = originalProducts.filter(p => {
        let matchVisual = (activeVisualFilter === 'ALL' || p.style === activeVisualFilter);
        let matchStyle = selectedStyles.length === 0 || selectedStyles.includes(p.style);
        let matchSize = selectedSizes.length === 0 || (p.colors || []).some(c => c.sizes && c.sizes.some(s => selectedSizes.includes(s.name)));
        let matchColor = selectedColors.length === 0 || (p.colors || []).some(c => selectedColors.includes(c.hex));
        return matchVisual && matchStyle && matchSize && matchColor;
    });
    closeFilterDrawer();
    renderCatalog(currentFilteredProducts);
}

function clearFilters() {
    document.querySelectorAll('#filter-panel input').forEach(el => el.checked = false);
    document.querySelectorAll('.filter-size-btn').forEach(btn => btn.classList.remove('border-slate-900', 'bg-slate-900', 'text-white', 'selected-size'));
    document.querySelectorAll('.filter-color-btn').forEach(btn => btn.classList.remove('ring-2', 'ring-slate-900', 'selected-color'));
    selectVisualFilter('ALL');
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
    renderRecentViewedSlider(null);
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
        const img = typeof resolveAssetUrl === 'function' ? resolveAssetUrl(rawImg) : rawImg;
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
        const rawImg1 = (p.images && p.images[0]) || '';
        const img1 = typeof resolveAssetUrl === 'function' ? resolveAssetUrl(rawImg1) : rawImg1;

        // Xác định prefix để gọi đúng product.html từ bất kỳ cấp thư mục nào
        const isInSubFolder = window.location.pathname.includes('/PRODUCT/') || window.location.pathname.includes('/product/');
        const prefix = isInSubFolder ? '' : '../PRODUCT/';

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
    icon.setAttribute('data-lucide', !group.classList.contains('hidden') ? 'x' : 'message-circle');
    if (window.lucide) lucide.createIcons({ root: document.getElementById('main-chat-btn') });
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

window.addEventListener('resize', checkFilterSliderArrows);

document.addEventListener('keydown', function (e) {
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

        const badgeModal = document.getElementById('voucher-badge-modal');
        if (badgeModal && !badgeModal.classList.contains('hidden')) {
            closeVoucherBadgeModal();
            return;
        }
    }
});

// Biến lưu tọa độ thao tác vuốt
let touchStartX = 0;
let touchStartY = 0;
let isNativeNavigation = false;

document.addEventListener('touchstart', function (e) {
    const startX = e.touches[0].clientX;
    const windowWidth = window.innerWidth;

    if (startX < 35 || startX > (windowWidth - 35)) {
        isNativeNavigation = true;
        return;
    }

    isNativeNavigation = false;
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;

    const quickModal = document.getElementById('quick-add-cart-modal');
    if (quickModal && !quickModal.classList.contains('hidden')) {
        quickModalTouchStartY = e.touches[0].clientY;
    }
}, { passive: true });

document.addEventListener('touchend', function (e) {
    if (isNativeNavigation) return;

    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;

    const deltaX = touchEndX - touchStartX;
    const deltaY = Math.abs(touchEndY - touchStartY);

    const quickModal = document.getElementById('quick-add-cart-modal');
    if (quickModal && !quickModal.classList.contains('hidden')) {
        const currentTouchEndY = e.changedTouches[0].clientY;
        const swipeDownDistance = currentTouchEndY - quickModalTouchStartY;

        if (swipeDownDistance > 50) {
            if (typeof closeQuickAddToCartModal === 'function') {
                closeQuickAddToCartModal();
            }
            return;
        }
    }

    const mobileNav = document.getElementById('mobile-nav-drawer');
    if (mobileNav && !mobileNav.classList.contains('hidden')) {
        if (deltaX < -50 && Math.abs(deltaX) > deltaY) {
            toggleMobileNavDrawer();
            clearAllBoldActiveStates();
            return;
        }
    }

    if (deltaX > 60 && deltaX > deltaY) {
        const drawers = ['quick-edit-drawer', 'voucher-drawer', 'cart-modal', 'search-modal', 'filter-drawer'];
        for (let id of drawers) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                if (id === 'quick-edit-drawer' && typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer();
                if (id === 'voucher-drawer' && typeof closeVoucherDrawer === 'function') closeVoucherDrawer();
                if (id === 'cart-modal' && typeof closeCartModal === 'function') closeCartModal();
                if (id === 'search-modal') closeSearchModal();
                if (id === 'filter-drawer') closeFilterDrawer();
                return;
            }
        }
    }
}, { passive: true });

document.addEventListener('DOMContentLoaded', function () {
    if (sessionStorage.getItem('auto_open_cart') === 'true') {
        sessionStorage.removeItem('auto_open_cart');
        if (typeof openCartModal === 'function') openCartModal();

        const pendingQuickEditIdx = sessionStorage.getItem('auto_open_quick_edit');
        if (pendingQuickEditIdx !== null) {
            sessionStorage.removeItem('auto_open_quick_edit');
            const idx = parseInt(pendingQuickEditIdx, 10);
            setTimeout(() => {
                if (typeof openQuickEdit === 'function') openQuickEdit(idx);
            }, 350);
        }
    }

    initPromoMarquee();
    loadVisualFilterCategories()
    loadProductsData();
});