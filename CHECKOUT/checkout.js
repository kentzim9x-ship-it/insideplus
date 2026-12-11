const CHECKOUT_SESSION_KEY = 'inside_checkout_form_data';

// 1. HÀM ĐÓNG GÓI DỮ LIỆU ĐƠN HÀNG CHUẨN
function buildOrderPayload() {
    const paymentMethodEl = document.querySelector('input[name="payment_method"]:checked');
    const paymentMethod = paymentMethodEl ? paymentMethodEl.value : 'COD';

    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');

    const provinceSelect = document.getElementById('province');
    const wardSelect = document.getElementById('ward');

    const provinceName = provinceSelect && provinceSelect.selectedIndex > 0 ? provinceSelect.options[provinceSelect.selectedIndex].text : '';
    const wardName = wardSelect && wardSelect.selectedIndex > 0 ? wardSelect.options[wardSelect.selectedIndex].text : '';
    const detailAddress = document.getElementById('address')?.value.trim() || '';

    // Lấy thông tin phí vận chuyển đã tính từ giao diện
    const shippingFeeEl = document.getElementById('summary-shipping-fee');
    const rawFee = shippingFeeEl ? (parseInt(shippingFeeEl.innerText.replace(/[^0-9]/g, ''), 10) || 0) : 0;

    const shipDiscountEl = document.getElementById('checkout-shipping-discount-row');
    const shipDiscountVal = shipDiscountEl ? (parseInt(shipDiscountEl.querySelector('span:last-child')?.innerText.replace(/[^0-9]/g, ''), 10) || 0) : 0;

    const shippingFee = Math.max(0, rawFee - shipDiscountVal);
    const isFreeShipping = shippingFee === 0;

    // Lấy tổng thanh toán cuối cùng
    const finalTotalEl = document.getElementById('summary-final-total');
    const totalAmount = finalTotalEl ? (parseInt(finalTotalEl.innerText.replace(/[^0-9]/g, ''), 10) || 0) : 0;

    const activeOrderVoucher = JSON.parse(localStorage.getItem('inside_active_order_voucher') || 'null');
    const activeShippingVoucher = JSON.parse(localStorage.getItem('inside_active_shipping_voucher') || 'null');
    const combinedVoucherCodes = [activeShippingVoucher?.code, activeOrderVoucher?.code].filter(Boolean).join(', ');

    return {
        customer: {
            fullName: document.getElementById('fullname')?.value.trim() || '',
            phone: document.getElementById('phone')?.value.trim() || '',
            email: document.getElementById('email')?.value.trim() || '',
            address: detailAddress,
            province: provinceName,
            ward: wardName,
            fullAddress: `${detailAddress}, ${wardName}, ${provinceName}`
        },
        payment: {
            method: paymentMethod,
            status: paymentMethod === 'COD' ? 'PENDING' : 'AWAITING_PAYMENT'
        },
        items: cartItems.map(item => {
            const rawTag = item.tag || item.badge || item.label || item.category || '';
            const productTag = Array.isArray(rawTag) ? rawTag[0] : rawTag;

            return {
                productId: item.productId || 'SKU_UNKNOWN',
                name: item.name,
                tag: productTag,
                color: item.colorName || 'Đen',
                size: item.size || 'S',
                quantity: item.quantity,
                price: item.price,
                image: item.image,
                totalPrice: item.price * item.quantity
            };
        }),
        shipping: {
            fee: shippingFee,
            isFreeShipping: isFreeShipping,
            feeText: isFreeShipping ? 'Miễn phí vận chuyển' : `${shippingFee.toLocaleString('vi-VN')} đ`
        },
        voucher: combinedVoucherCodes || null,
        totalAmount: totalAmount
    };
}

// 2. HÀM XỬ LÝ KHI BẤM THANH TOÁN
async function handlePlaceOrder(e) {
    if (e) e.preventDefault();

    // Kiểm tra lại tồn kho trước khi gửi đơn hàng
    if (typeof ensureAllProductsLoaded === 'function') {
        await ensureAllProductsLoaded();
    }
    const currentCart = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    for (let item of currentCart) {
        const stockCheck = typeof checkProductStock === 'function'
            ? checkProductStock(item.productId, item.colorName, item.size, item.quantity)
            : { valid: true, maxStock: 999, isOutOfStock: false };

        if (stockCheck.isOutOfStock || stockCheck.maxStock === 0) {
            renderCheckoutSummary();
            showCartToast(`Sản phẩm "${item.name}" (${item.colorName} - Size ${item.size}) đã hết hàng. Vui lòng quay lại giỏ hàng để điều chỉnh!`);
            return;
        }
        if (!stockCheck.valid) {
            renderCheckoutSummary();
            showCartToast(`Sản phẩm "${item.name}" (${item.colorName} - Size ${item.size}) vượt quá tồn kho (Còn lại: ${stockCheck.maxStock})!`);
            return;
        }
    }

    const submitBtn = document.getElementById('btn-submit-order');
    const originalBtnText = submitBtn ? submitBtn.innerText : 'Thanh toán';

    try {
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerText = 'ĐANG XỬ LÝ...';
        }

        // Đóng gói dữ liệu đơn hàng
        const orderPayload = buildOrderPayload();

        // Gửi dữ liệu lên Google Apps Script
        const result = await OrderService.createOrder(orderPayload);

        if (result && result.success) {
            // Đính kèm Mã đơn hàng thực tế vừa sinh
            orderPayload.orderId = result.orderId;

            // LƯU ĐỆM ĐƠN HÀNG VÀO LOCALSTORAGE TRƯỚC KHI XÓA GIỎ HÀNG
            localStorage.setItem('inside_last_order', JSON.stringify(orderPayload));

            // Xóa giỏ hàng sau khi đã lưu thông tin đơn thành công[cite: 2]
            localStorage.removeItem('inside_cart');
            localStorage.removeItem('inside_active_order_voucher');
            localStorage.removeItem('inside_active_shipping_voucher');
            sessionStorage.removeItem('inside_manual_ship_voucher');
            sessionStorage.removeItem(CHECKOUT_SESSION_KEY);

            // Điều hướng sang trang Order Success đúng orderId
            window.location.href = `order-success.html?orderId=${result.orderId}`;
        } else {
            showCartToast('Có lỗi xảy ra trong quá trình lưu đơn hàng: ' + (result.error || 'Vui lòng thử lại!'));
        }
    } catch (err) {
        console.error('Lỗi khi đặt hàng:', err);
        showCartToast('Không thể kết nối đến máy chủ xử lý đơn hàng. Vui lòng kiểm tra lại kết nối mạng!');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerText = originalBtnText;
        }
    }
}

// 3. HÀM LƯU DỮ LIỆU FORM
function saveCheckoutSession() {
    const formData = {
        fullname: capitalizeWords((document.getElementById('fullname')?.value || '').trim()),
        phone: (document.getElementById('phone')?.value || '').trim(),
        email: (document.getElementById('email')?.value || '').trim(),
        province: document.getElementById('province')?.value || '',
        ward: document.getElementById('ward')?.value || '',
        address: (document.getElementById('address')?.value || '').trim(),
        note: (document.getElementById('note')?.value || '').trim()
    };
    sessionStorage.setItem(CHECKOUT_SESSION_KEY, JSON.stringify(formData));
}

// 4. HÀM KHÔI PHÚC DỮ LIỆU TỪ SESSION STORAGE
function loadCheckoutSession() {
    const savedData = sessionStorage.getItem(CHECKOUT_SESSION_KEY);
    if (!savedData) return;

    try {
        const formData = JSON.parse(savedData);

        if (formData.fullname && document.getElementById('fullname'))
            document.getElementById('fullname').value = formData.fullname;

        if (formData.phone && document.getElementById('phone'))
            document.getElementById('phone').value = formData.phone;

        if (formData.email && document.getElementById('email'))
            document.getElementById('email').value = formData.email;

        if (formData.address && document.getElementById('address'))
            document.getElementById('address').value = formData.address;

        if (formData.note && document.getElementById('note'))
            document.getElementById('note').value = formData.note;

        if (formData.province && document.getElementById('province')) {
            document.getElementById('province').value = formData.province;
            onProvinceChange(false);

            if (formData.ward && document.getElementById('ward')) {
                document.getElementById('ward').value = formData.ward;
            }
        }

        validateShippingForm();
        renderCheckoutSummary();
    } catch (err) {
        console.error("Lỗi khi khôi phục session checkout:", err);
    }
}

// 5. ĐẮNG KÝ LẮNG NGHE SỰ KIỆN NHẬP LIỆU
function attachSessionInputListeners() {
    const fieldIds = ['fullname', 'phone', 'email', 'address', 'note'];
    fieldIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                saveCheckoutSession();
                validateShippingForm();
            });
        }
    });

    const wardSelect = document.getElementById('ward');
    if (wardSelect) {
        wardSelect.addEventListener('change', () => {
            saveCheckoutSession();
            validateShippingForm();
            renderCheckoutSummary();
        });
    }
}

// 6. CHECK DỮ LIỆU BẮT BUỘC
let hasCheckoutStockError = false;

// 6. CHECK DỮ LIỆU BẮT BUỘC + TÌNH TRẠNG TỒN KHO
function validateShippingForm() {
    const fullname = document.getElementById('fullname')?.value.trim() || '';
    const phone = document.getElementById('phone')?.value.trim() || '';
    const email = document.getElementById('email')?.value.trim() || '';
    const province = document.getElementById('province')?.value || '';
    const ward = document.getElementById('ward')?.value || '';
    const address = document.getElementById('address')?.value.trim() || '';

    const isPhoneValid = /^(0|\+84)[0-9]{8,10}$/.test(phone);
    // Email không bắt buộc: để trống vẫn hợp lệ, chỉ báo sai nếu khách gõ sai định dạng
    const isEmailValid = email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    const isFormValid = fullname.length >= 2 && isPhoneValid && isEmailValid && province !== '' && ward !== '' && address.length >= 3;
    const canSubmit = isFormValid && !hasCheckoutStockError;

    const paymentBlock = document.getElementById('payment-methods-block');
    const submitBtn = document.getElementById('btn-submit-order');

    if (isFormValid) {
        if (paymentBlock) paymentBlock.classList.remove('hidden');
    } else {
        if (paymentBlock) paymentBlock.classList.add('hidden');
    }

    if (submitBtn) {
        if (canSubmit) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('bg-[#b0b0b0]', 'cursor-not-allowed');
            submitBtn.classList.add('bg-slate-950', 'hover:bg-black', 'cursor-pointer');
        } else {
            submitBtn.disabled = true;
            submitBtn.classList.add('bg-[#b0b0b0]', 'cursor-not-allowed');
            submitBtn.classList.remove('bg-slate-950', 'hover:bg-black', 'cursor-pointer');
        }
    }

    return canSubmit;
}

let isDetailsExpanded = true;
let provincesData = [];

// API LẤY TỈNH/THÀNH VÀ PHƯỜNG/XÃ
async function fetchProvinces() {
    try {
        const response = await fetch('https://provinces.open-api.vn/api/?depth=3');
        provincesData = await response.json();
        const provinceSelect = document.getElementById('province');
        if (!provinceSelect) return;

        provinceSelect.innerHTML = '<option value="">Tỉnh / Thành phố</option>';
        provincesData.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.code;
            opt.textContent = p.name;
            provinceSelect.appendChild(opt);
        });

        loadCheckoutSession();
    } catch (err) {
        console.error("Không lấy được dữ liệu hành chính:", err);
    }
}

function onProvinceChange(resetWard = true) {
    const provinceSelect = document.getElementById('province');
    if (!provinceSelect) return;

    const provinceCode = provinceSelect.value;
    const wardSelect = document.getElementById('ward');
    if (!wardSelect) return;

    wardSelect.innerHTML = '<option value="">Phường / Xã</option>';

    if (provinceCode) {
        const selectedProv = provincesData.find(p => p.code == provinceCode);
        if (selectedProv && selectedProv.districts) {
            let allWards = [];
            selectedProv.districts.forEach(d => {
                if (d.wards) allWards = allWards.concat(d.wards);
            });

            allWards.forEach(w => {
                const opt = document.createElement('option');
                opt.value = w.code;
                opt.textContent = w.name;
                wardSelect.appendChild(opt);
            });
        }
    }

    if (resetWard) {
        saveCheckoutSession();
    }
    validateShippingForm();
    renderCheckoutSummary();
}

function toggleProductDetails() {
    isDetailsExpanded = !isDetailsExpanded;
    const detailsDiv = document.getElementById('checkout-product-details');
    const btnToggle = document.getElementById('btn-toggle-details');

    if (isDetailsExpanded) {
        detailsDiv.classList.remove('hidden');
        btnToggle.innerText = 'Thu gọn';
    } else {
        detailsDiv.classList.add('hidden');
        btnToggle.innerText = 'Chi tiết';
    }
}

function openVoucherModal() {
    if (typeof unifyVoucherFormUI === 'function') unifyVoucherFormUI();
    renderVoucherModalList();
    const modal = document.getElementById('voucher-modal');
    const panel = document.getElementById('voucher-panel');

    if (modal && panel) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        document.body.classList.add('overflow-hidden');

        if (window.innerWidth < 640) {
            setTimeout(() => {
                panel.classList.remove('translate-x-full');
                panel.classList.add('translate-x-0');
            }, 10);
        } else {
            setTimeout(() => {
                modal.classList.add('voucher-pc-open');
            }, 10);
        }
    }
}

function closeVoucherModal() {
    const modal = document.getElementById('voucher-modal');
    const panel = document.getElementById('voucher-panel');

    if (modal && panel) {
        if (window.innerWidth < 640) {
            panel.classList.remove('translate-x-0');
            panel.classList.add('translate-x-full');
            setTimeout(() => {
                modal.classList.add('hidden');
                modal.classList.remove('flex');
                document.body.classList.remove('overflow-hidden');
            }, 300);
        } else {
            modal.classList.remove('voucher-pc-open');
            setTimeout(() => {
                modal.classList.add('hidden');
                modal.classList.remove('flex');
                document.body.classList.remove('overflow-hidden');
            }, 200);
        }
    }
}

function renderVoucherModalList() {
    const container = document.getElementById('voucher-list-container');
    if (!container) return;

    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const rawSubtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);

    if (typeof syncBestShippingVoucher === 'function') {
        syncBestShippingVoucher(rawSubtotal, false);
    }

    if (typeof renderGroupedVoucherSections === 'function') {
        renderGroupedVoucherSections(container, rawSubtotal, 'selectVoucherFromModal');
    }
}

function selectVoucherFromModal(code) {
    if (typeof selectVoucher === 'function') {
        selectVoucher(code, false);
        renderCheckoutSummary();
        renderVoucherModalList();
    }
}

function applyModalInputVoucher() {
    const input = document.getElementById('voucher-modal-input');
    if (!input) return;
    const inputVal = input.value.trim().toUpperCase();
    if (!inputVal) return;

    const voucherList = (typeof availableVouchers !== 'undefined') ? availableVouchers : [];
    const found = voucherList.find(v => v.code.toUpperCase() === inputVal);

    if (found) {
        selectVoucherFromModal(found.code);
        input.value = '';
    } else {
        showCartToast('Mã giảm giá không tồn tại!');
    }
}

/* RENDER TỔNG QUAN ĐƠN HÀNG */
function renderCheckoutSummary() {
    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const detailsDiv = document.getElementById('checkout-product-details');
    const totalCountEl = document.getElementById('summary-total-count');
    const subtotalEl = document.getElementById('summary-subtotal');
    const finalTotalEl = document.getElementById('summary-final-total');
    const shippingFeeEl = document.getElementById('summary-shipping-fee');
    const voucherTagEl = document.getElementById('applied-voucher-tag');
    const discountBreakdownList = document.getElementById('discount-breakdown-list');

    if (!cartItems || cartItems.length === 0) {
        showCartToast('Giỏ hàng trống! Đang quay lại trang chủ...');
        setTimeout(() => {
            window.location.href = '../index.html';
        }, 1200);
        return;
    }

    const totalQty = cartItems.reduce((sum, item) => sum + item.quantity, 0);
    if (totalCountEl) totalCountEl.innerText = totalQty;

    let originalSubtotal = 0;
    let directDiscount = 0;
    hasCheckoutStockError = false;

    detailsDiv.innerHTML = cartItems.map(item => {
        const actualPrice = Number(item.price) || 0;
        const rawOrigPrice = Number(item.originalPrice) || 0;
        const hasDiscount = rawOrigPrice > actualPrice;
        const itemOrigPrice = hasDiscount ? rawOrigPrice : actualPrice;
        const discountPercent = hasDiscount ? Math.round((1 - actualPrice / rawOrigPrice) * 100) : 0;

        originalSubtotal += itemOrigPrice * item.quantity;
        directDiscount += (itemOrigPrice - actualPrice) * item.quantity;

        const allProductSources = [
            ...(typeof PRODUCTS !== 'undefined' ? PRODUCTS : []),
            ...(typeof ALL_PRODUCTS !== 'undefined' ? ALL_PRODUCTS : []),
            ...(typeof products !== 'undefined' ? products : []),
            ...(typeof productList !== 'undefined' ? productList : [])
        ];
        const matchedProd = allProductSources.find(p =>
            (p.id && p.id === item.productId) ||
            (p.sku && p.sku === item.productId) ||
            (p.name && p.name === item.name)
        );

        const rawTag = item.tag || item.badge || item.label || item.category ||
            matchedProd?.tag || matchedProd?.badge || matchedProd?.label || matchedProd?.category || '';
        const productTag = Array.isArray(rawTag) ? rawTag[0] : rawTag;

        // --- KIỂM TRA TỒN KHO & TẠO NHÃN MỜ TRÊN ẢNH ---
        const stockCheck = typeof checkProductStock === 'function'
            ? checkProductStock(item.productId, item.colorName, item.size, item.quantity)
            : { valid: true, maxStock: 999, isOutOfStock: false };

        const isItemOutOfStock = stockCheck.isOutOfStock || stockCheck.maxStock === 0;
        let imageStockOverlayHtml = '';
        let stockWarningHtml = '';

        if (isItemOutOfStock) {
            imageStockOverlayHtml = `
                <div class="font-tech absolute bottom-1 inset-x-1 bg-white/90 backdrop-blur-md border border-red-200/80 py-0.5 px-1 flex items-center justify-center gap-1 pointer-events-none select-none">
                    <span class="w-1 h-1 bg-red-600 shrink-0"></span>
                    <span class="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-red-600 leading-none truncate">Hết hàng</span>
                </div>
            `;
            hasCheckoutStockError = true;
            stockWarningHtml = `<p class="text-red-600 font-bold text-[11px] pt-1 leading-tight">* Sản phẩm đã hết hàng, vui lòng quay lại giỏ hàng để điều chỉnh</p>`;
        } else if (stockCheck.maxStock < 20) {
            imageStockOverlayHtml = `
                <div class="font-tech absolute bottom-1 inset-x-1 bg-white/85 backdrop-blur-md border border-slate-200/80 py-0.5 px-1 flex items-center justify-center gap-1 pointer-events-none select-none">
                    <span class="w-1 h-1 bg-amber-500 animate-pulse shrink-0"></span>
                    <span class="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-slate-900 leading-none truncate">Sắp hết hàng</span>
                </div>
            `;
        }

        if (!isItemOutOfStock && (!stockCheck.valid || item.quantity > stockCheck.maxStock)) {
            hasCheckoutStockError = true;
            stockWarningHtml = `<p class="text-red-600 font-bold text-[11px] pt-1 leading-tight">* Vượt quá tồn kho (Còn lại: ${stockCheck.maxStock})</p>`;
        }

        return `
            <div class="flex gap-3.5 items-stretch py-2.5 border-b border-slate-50 last:border-0">
                <div class="relative w-20 sm:w-24 h-20 sm:h-24 bg-[#f8f8f8] rounded-none overflow-hidden shrink-0">
                    <img src="${item.image}" class="w-full h-full object-cover block ${isItemOutOfStock ? 'opacity-60' : ''}">
                    ${imageStockOverlayHtml}
                </div>
                <div class="flex-1 min-w-0 flex flex-col justify-between">
                    <div class="flex flex-col items-start">
                        ${productTag ? `<span class="bg-[#f0f0f0] text-slate-600 px-1.5 py-[2px] text-[9px] font-semibold uppercase leading-none mb-1">${productTag}</span>` : ''}
                        <h4 class="font-semibold text-sm sm:text-base text-slate-900 truncate w-full leading-none">${item.name}</h4>
                        <p class="!text-[11px] !leading-none text-slate-400 mt-1.5">${item.colorName || 'Đen'} - ${item.productId || 'SK001'} | ${item.size || 'S'}</p>
                    </div>
                    <div class="pt-1.5">
                        <div class="flex items-center gap-2 whitespace-nowrap leading-none">
                            <span class="font-medium text-sm sm:text-base text-slate-900 leading-none">${(actualPrice * item.quantity).toLocaleString('vi-VN')} đ</span>
                            ${hasDiscount ? `
                                <span class="text-slate-400 line-through text-[13px] leading-none">${(rawOrigPrice * item.quantity).toLocaleString('vi-VN')} đ</span>
                                <span class="bg-slate-100 text-slate-600 px-1 py-[1px] text-[11px] font-medium leading-none">-${discountPercent}%</span>
                            ` : ''}
                        </div>
                        ${stockWarningHtml}
                    </div>
                </div>
                <span class="font-bold text-sm sm:text-base text-slate-800 shrink-0 self-center">x ${item.quantity}</span>
            </div>
        `;
    }).join('');

    const currentPriceTotal = originalSubtotal - directDiscount;

    // 1. Tự động áp dụng voucher vận chuyển giá trị cao nhất nếu đủ điều kiện
    if (typeof syncBestShippingVoucher === 'function') {
        syncBestShippingVoucher(currentPriceTotal, false);
    }

    let orderV = JSON.parse(localStorage.getItem('inside_active_order_voucher') || 'null');
    let shipV = JSON.parse(localStorage.getItem('inside_active_shipping_voucher') || 'null');

    if (orderV && currentPriceTotal < orderV.minOrder) {
        orderV = null;
        localStorage.removeItem('inside_active_order_voucher');
    }
    if (shipV && currentPriceTotal < shipV.minOrder) {
        shipV = null;
        localStorage.removeItem('inside_active_shipping_voucher');
    }

    // 2. Hiển thị tối đa 2 tag mã voucher cùng màu xanh dương, bỏ tiền tố SHIP:
    if (voucherTagEl) {
        const tagHtmls = [];
        if (shipV) {
            tagHtmls.push(`<span class="inline-block bg-blue-50 text-blue-600 font-bold text-[11px] px-2.5 py-1 uppercase font-tech tracking-wider border border-blue-200 mr-1.5">${shipV.code}</span>`);
        }
        if (orderV) {
            tagHtmls.push(`<span class="inline-block bg-blue-50 text-blue-600 font-bold text-[11px] px-2.5 py-1 uppercase font-tech tracking-wider border border-blue-200">${orderV.code}</span>`);
        }

        if (tagHtmls.length > 0) {
            voucherTagEl.innerHTML = tagHtmls.join('');
            voucherTagEl.classList.remove('hidden');
        } else {
            voucherTagEl.classList.add('hidden');
        }
    }

    // 3. Tính phí vận chuyển gốc theo địa chỉ
    const provinceSelect = document.getElementById('province');
    const wardSelect = document.getElementById('ward');

    const selectedProvinceText = provinceSelect && provinceSelect.selectedIndex > 0
        ? provinceSelect.options[provinceSelect.selectedIndex].text
        : '';
    const selectedWardText = wardSelect && wardSelect.selectedIndex > 0
        ? wardSelect.options[wardSelect.selectedIndex].text
        : '';

    const rawShippingFee = typeof calculateShippingFee === 'function'
        ? calculateShippingFee(selectedProvinceText, selectedWardText)
        : ((typeof SHIPPING_CONFIG !== 'undefined' && SHIPPING_CONFIG.defaultFee) ? SHIPPING_CONFIG.defaultFee : 50000);

    // 4. Tính mức giảm của Voucher vận chuyển
    let shippingDiscount = 0;
    if (shipV) {
        shippingDiscount = shipV.discountType === 'percent'
            ? Math.round((rawShippingFee * shipV.discountValue) / 100)
            : shipV.discountValue;
        shippingDiscount = Math.min(rawShippingFee, shippingDiscount);
    }
    const effectiveShippingFee = Math.max(0, rawShippingFee - shippingDiscount);

    // 5. Tính mức giảm của Voucher đơn hàng
    let orderDiscount = 0;
    if (orderV) {
        orderDiscount = orderV.discountType === 'percent'
            ? Math.round((currentPriceTotal * orderV.discountValue) / 100)
            : orderV.discountValue;
    }

    // 6. Hiển thị giảm giá trực tiếp & giảm giá đơn hàng ở danh sách trên Phí vận chuyển
    let discountBreakdownHtml = `
        <div class="flex justify-between text-slate-600 items-start gap-2">
            <span>Giảm giá trực tiếp</span>
            <span class="font-bold text-red-600 shrink-0">-${directDiscount.toLocaleString('vi-VN')} đ</span>
        </div>
    `;

    if (orderDiscount > 0 && orderV) {
        const voucherLabelText = orderV.title
            ? `${orderV.title} (${orderV.desc || orderV.code})`
            : orderV.code;

        discountBreakdownHtml += `
            <div class="flex justify-between text-slate-600 items-start gap-2">
                <span>${voucherLabelText}</span>
                <span class="font-bold text-red-600 shrink-0">-${orderDiscount.toLocaleString('vi-VN')} đ</span>
            </div>
        `;
    }

    if (discountBreakdownList) {
        discountBreakdownList.innerHTML = discountBreakdownHtml;
    }

    // 7. Giữ nguyên Phí vận chuyển gốc (VD: 70.000 đ) & chèn Ưu đãi vận chuyển ngay bên dưới
    if (shippingFeeEl) {
        shippingFeeEl.innerText = rawShippingFee.toLocaleString('vi-VN') + ' đ';
        shippingFeeEl.className = 'font-bold text-slate-900 shrink-0';

        const shippingRow = shippingFeeEl.closest('.flex');
        if (shippingRow && shippingRow.parentElement) {
            let shipDiscountRow = document.getElementById('checkout-shipping-discount-row');
            if (shippingDiscount > 0 && shipV) {
                if (!shipDiscountRow) {
                    shipDiscountRow = document.createElement('div');
                    shipDiscountRow.id = 'checkout-shipping-discount-row';
                    shipDiscountRow.className = 'flex justify-between text-slate-600 items-start gap-2';
                    shippingRow.insertAdjacentElement('afterend', shipDiscountRow);
                }
                shipDiscountRow.innerHTML = `
                    <span>Ưu đãi vận chuyển (${shipV.code})</span>
                    <span class="font-bold text-blue-600 shrink-0">-${shippingDiscount.toLocaleString('vi-VN')} đ</span>
                `;
            } else if (shipDiscountRow) {
                shipDiscountRow.remove();
            }
        }
    }

    const afterDiscountTotal = Math.max(0, currentPriceTotal - orderDiscount);
    const finalTotal = afterDiscountTotal + effectiveShippingFee;

    if (subtotalEl) subtotalEl.innerText = originalSubtotal.toLocaleString('vi-VN') + ' đ';
    if (finalTotalEl) finalTotalEl.innerText = finalTotal.toLocaleString('vi-VN') + ' đ';

    // Cập nhật trạng thái nút Thanh toán ngay khi kiểm tra xong tồn kho
    validateShippingForm();
}

// Hàm viết hoa chữ cái đầu mỗi từ (hỗ trợ tiếng Việt)
function capitalizeWords(str) {
    if (!str) return '';
    return str
        .toLowerCase()
        .replace(/(^|\s)\S/g, char => char.toUpperCase());
}

// Viết hoa ngay khi gõ mà vẫn giữ nguyên vị trí con trỏ & không lỗi bộ gõ Telex/VNI
function formatFullnameInput(input) {
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const formatted = capitalizeWords(input.value);
    if (input.value !== formatted) {
        input.value = formatted;
        input.setSelectionRange(start, end);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    fetchProvinces();
    renderCheckoutSummary();
    attachSessionInputListeners();
    if (window.lucide) lucide.createIcons();

    // Nạp dữ liệu kho mới nhất từ JSON rồi cập nhật lại giao diện & trạng thái nút Thanh toán
    if (typeof ensureAllProductsLoaded === 'function') {
        ensureAllProductsLoaded().then(() => {
            renderCheckoutSummary();
        });
    }

    const checkoutForm = document.querySelector('form');
    if (checkoutForm) {
        checkoutForm.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                return false;
            }
        });
    }
});

window.addEventListener('pageshow', (event) => {
    loadCheckoutSession();
});

// BẮT SỰ KIỆN PHÍM ESC & VUỐT SANG PHẢI ĐỂ ĐÓNG VOUCHER MODAL
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
        const modal = document.getElementById('voucher-modal');
        if (modal && !modal.classList.contains('hidden')) {
            closeVoucherModal();
        }
    }
});

let voucherTouchStartX = 0;
let voucherTouchStartY = 0;
let isVoucherEdgeSwipe = false;

document.addEventListener('touchstart', (e) => {
    const startX = e.touches[0].clientX;

    if (startX < 35) {
        isVoucherEdgeSwipe = true;
        return;
    }

    isVoucherEdgeSwipe = false;
    voucherTouchStartX = e.changedTouches[0].screenX;
    voucherTouchStartY = e.changedTouches[0].screenY;
}, { passive: true });

document.addEventListener('touchend', (e) => {
    if (isVoucherEdgeSwipe) return;

    const modal = document.getElementById('voucher-modal');
    if (modal && !modal.classList.contains('hidden')) {
        const touchEndX = e.changedTouches[0].screenX;
        const touchEndY = e.changedTouches[0].screenY;

        const deltaX = touchEndX - voucherTouchStartX;
        const deltaY = Math.abs(touchEndY - voucherTouchStartY);

        if (deltaX > 60 && deltaX > deltaY) {
            closeVoucherModal();
        }
    }
}, { passive: true });