const CHECKOUT_SESSION_KEY = 'inside_checkout_form_data';

// 1. HÀM ĐÓNG GÓI DỮ LIỆU ĐƠN HÀNG CHUẨN
function buildOrderPayload() {
    const paymentMethodEl = document.querySelector('input[name="payment_method"]:checked');
    const paymentMethod = paymentMethodEl ? paymentMethodEl.value : 'COD';

    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const activeVoucher = JSON.parse(localStorage.getItem('inside_active_voucher') || 'null');

    const provinceSelect = document.getElementById('province');
    const wardSelect = document.getElementById('ward');

    const provinceName = provinceSelect && provinceSelect.selectedIndex > 0 ? provinceSelect.options[provinceSelect.selectedIndex].text : '';
    const wardName = wardSelect && wardSelect.selectedIndex > 0 ? wardSelect.options[wardSelect.selectedIndex].text : '';
    const detailAddress = document.getElementById('address')?.value.trim() || '';

    // Lấy thông tin phí vận chuyển đã tính từ giao diện
    const shippingFeeEl = document.getElementById('summary-shipping-fee');
    const shippingFeeText = shippingFeeEl ? shippingFeeEl.innerText.trim() : '0 đ';
    const isFreeShipping = shippingFeeText.toLowerCase().includes('miễn phí') || shippingFeeText === '0 đ';
    const shippingFee = isFreeShipping ? 0 : (parseInt(shippingFeeText.replace(/[^0-9]/g, ''), 10) || 0);

    // Lấy tổng thanh toán cuối cùng
    const finalTotalEl = document.getElementById('summary-final-total');
    const totalAmount = finalTotalEl ? (parseInt(finalTotalEl.innerText.replace(/[^0-9]/g, ''), 10) || 0) : 0;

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
        items: cartItems.map(item => ({
            productId: item.productId || 'SKU_UNKNOWN',
            name: item.name,
            color: item.colorName || 'Đen',
            size: item.size || 'S',
            quantity: item.quantity,
            price: item.price,
            image: item.image,
            totalPrice: item.price * item.quantity
        })),
        shipping: {
            fee: shippingFee,
            isFreeShipping: isFreeShipping,
            feeText: isFreeShipping ? 'Miễn phí vận chuyển' : `${shippingFee.toLocaleString('vi-VN')} đ`
        },
        voucher: activeVoucher ? activeVoucher.code : null,
        totalAmount: totalAmount
    };
}

// 2. HÀM XỬ LÝ KHI BẤM THANH TOÁN
async function handlePlaceOrder(e) {
    if (e) e.preventDefault();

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
            localStorage.removeItem('inside_active_voucher');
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
        fullname: document.getElementById('fullname')?.value || '',
        phone: document.getElementById('phone')?.value || '',
        email: document.getElementById('email')?.value || '',
        province: document.getElementById('province')?.value || '',
        ward: document.getElementById('ward')?.value || '',
        address: document.getElementById('address')?.value || '',
        note: document.getElementById('note')?.value || ''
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

    const isValid = fullname.length >= 2 && isPhoneValid && isEmailValid && province !== '' && ward !== '' && address.length >= 3;

    const paymentBlock = document.getElementById('payment-methods-block');
    const submitBtn = document.getElementById('btn-submit-order');

    if (isValid) {
        if (paymentBlock) paymentBlock.classList.remove('hidden');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('bg-[#b0b0b0]', 'cursor-not-allowed');
            submitBtn.classList.add('bg-slate-950', 'hover:bg-black', 'cursor-pointer');
        }
    } else {
        if (paymentBlock) paymentBlock.classList.add('hidden');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('bg-[#b0b0b0]', 'cursor-not-allowed');
            submitBtn.classList.remove('bg-slate-950', 'hover:bg-black', 'cursor-pointer');
        }
    }

    return isValid;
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

function handleVoucherInput() {
    const input = document.getElementById('voucher-input');
    const btn = document.getElementById('btn-apply-voucher');
    if (!input || !btn) return;

    if (input.value.trim().length > 0) {
        btn.classList.add('btn-voucher-active');
    } else {
        btn.classList.remove('btn-voucher-active');
    }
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

function renderVoucherModalList() {
    const container = document.getElementById('voucher-list-container');
    if (!container) return;

    const voucherList = (typeof availableVouchers !== 'undefined') ? availableVouchers : [];
    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const activeVoucher = JSON.parse(localStorage.getItem('inside_active_voucher') || 'null');

    const rawSubtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);

    if (voucherList.length === 0) {
        container.innerHTML = `
            <div class="py-12 text-center text-slate-400 text-xs uppercase tracking-widest font-medium">
                Hiện chưa có mã ưu đãi khả dụng
            </div>
        `;
        return;
    }

    container.innerHTML = voucherList.map(v => {
        const isSelected = activeVoucher && activeVoucher.code === v.code;
        const canApply = rawSubtotal >= v.minOrder;
        const missingAmount = Math.max(0, v.minOrder - rawSubtotal);
        const progressPercent = v.minOrder > 0 ? Math.min(100, Math.round((rawSubtotal / v.minOrder) * 100)) : 100;

        // Định dạng giá trị hiển thị lớn ở cột trái (VD: 10% hoặc 50K)
        const shortValue = v.discountType === 'percent'
            ? `${v.discountValue}<span class="text-sm sm:text-base font-bold ml-0.5">%</span>`
            : `${Math.round(v.discountValue / 1000)}<span class="text-xs sm:text-sm font-bold ml-0.5">K</span>`;

        // Cấu hình giao diện theo 3 trạng thái: Đang chọn / Đủ điều kiện / Chưa đủ điều kiện
        let wrapperClass = '';
        let leftColClass = '';
        let plusColorClass = '';
        let holeBgClass = 'bg-white';
        let actionBtnHtml = '';

        if (isSelected) {
            wrapperClass = 'border-[#1d3b8a] bg-[#f8faff] shadow-sm';
            leftColClass = 'bg-[#1d3b8a] text-white';
            plusColorClass = 'text-blue-300';
            actionBtnHtml = `
                <button type="button" onclick="selectVoucherFromModal('${v.code}')" 
                    class="px-3.5 py-1.5 bg-[#1d3b8a] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.15em] hover:bg-blue-950 transition cursor-pointer flex items-center gap-1.5">
                    <span>ĐANG DÙNG</span>
                    <span class="text-blue-200">✓</span>
                </button>`;
        } else if (canApply) {
            wrapperClass = 'border-slate-200 bg-white hover:border-slate-900 transition-colors duration-200';
            leftColClass = 'bg-[#111111] text-white';
            plusColorClass = 'text-blue-400';
            actionBtnHtml = `
                <button type="button" onclick="selectVoucherFromModal('${v.code}')" 
                    class="px-4 py-1.5 bg-[#111111] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.15em] hover:bg-slate-800 transition cursor-pointer">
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

        // Bấm vào mã code để sao chép nhanh (dùng hàm có sẵn hoặc fallback)
        const copyOnClick = typeof copyVoucherCodeQuick === 'function'
            ? `copyVoucherCodeQuick(event, '${v.code}')`
            : `event.stopPropagation(); navigator.clipboard.writeText('${v.code}'); if (typeof showCartToast === 'function') showCartToast('Đã sao chép mã ưu đãi ${v.code}');`;

        return `
        <div class="group my-3.5 border ${wrapperClass} flex items-stretch overflow-hidden voucher-scoped-font relative">
            
            <!-- CỘT TRÁI: NHÃN DỆT THỜI TRANG (GARMENT LABEL) -->
            <div class="w-24 sm:w-28 shrink-0 ${leftColClass} p-3 flex flex-col items-center justify-between text-center select-none relative">
                
                <!-- Lỗ đục tag đặc trưng -->
                <span class="w-2 h-2 rounded-full ${holeBgClass} opacity-90 shadow-inner"></span>

                <!-- Giá trị giảm giá trung tâm -->
                <div class="my-1.5">
                    <span class="block text-[8px] font-bold uppercase tracking-[0.22em] opacity-70 mb-0.5">GIẢM</span>
                    <div class="text-2xl sm:text-[26px] font-black tracking-tighter leading-none flex items-baseline justify-center">
                        ${shortValue}
                    </div>
                </div>

                <!-- Tên thương hiệu INSIDE+ -->
                <div class="w-full pt-1.5 border-t border-dashed ${canApply || isSelected ? 'border-white/20' : 'border-slate-300'}">
                    <span class="text-[8px] font-black tracking-[0.2em] uppercase">
                        INSIDE<span class="${plusColorClass} font-black">+</span>
                    </span>
                </div>
            </div>

            <!-- CỘT PHẢI: THÔNG TIN CHI TIẾT & THAO TÁC -->
            <div class="flex-1 p-3.5 sm:p-4 flex flex-col justify-between min-w-0">
                
                <!-- Hàng trên: Tag phân loại & Mã Code bấm sao chép -->
                <div>
                    <div class="flex items-center justify-between gap-2 mb-1.5">
                        <span class="text-[9px] font-bold uppercase tracking-[0.18em] ${isSelected ? 'text-[#1d3b8a]' : 'text-slate-400'}">
                            ${isSelected ? '● ĐÃ CHỌN ƯU ĐÃI' : 'PRIVILEGE OFFER'}
                        </span>
                        
                        <button type="button" onclick="${copyOnClick}" title="Nhấn để sao chép mã"
                            class="inline-flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 text-slate-800 font-mono text-[11px] font-bold tracking-wider transition cursor-pointer">
                            <span>${v.code}</span>
                            <svg class="w-3 h-3 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/>
                            </svg>
                        </button>
                    </div>

                    <!-- Tiêu đề & Mô tả -->
                    <h4 class="font-extrabold text-sm sm:text-[15px] uppercase tracking-tight ${canApply || isSelected ? 'text-slate-900' : 'text-slate-600'} leading-snug truncate">
                        ${v.title || v.code}
                    </h4>
                    <p class="text-[11px] sm:text-xs text-slate-500 font-normal mt-0.5 line-clamp-1">
                        ${v.desc || ('Đơn hàng tối thiểu ' + v.minOrder.toLocaleString('vi-VN') + 'đ')}
                    </p>
                </div>

                <!-- Thanh tiến trình siêu mảnh (Chỉ hiện khi chưa đủ điều kiện) -->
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

                <!-- Chân thẻ: Điều kiện tối thiểu & Nút hành động -->
                <div class="flex items-center justify-between gap-2 pt-2.5 mt-2 ${canApply ? 'border-t border-slate-100' : ''}">
                    <span class="text-[11px] text-slate-400 font-medium truncate">
                        ${v.minOrder > 0 ? `Đơn từ ${v.minOrder.toLocaleString('vi-VN')}đ` : 'Áp dụng mọi đơn'}
                    </span>
                    <div class="shrink-0">
                        ${actionBtnHtml}
                    </div>
                </div>

            </div>
        </div>`;
    }).join('');
}

function selectVoucherFromModal(code) {
    const voucherList = (typeof availableVouchers !== 'undefined') ? availableVouchers : [];
    const v = voucherList.find(item => item.code === code);
    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const rawSubtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);

    let activeVoucher = JSON.parse(localStorage.getItem('inside_active_voucher') || 'null');

    if (v) {
        if (activeVoucher && activeVoucher.code === v.code) {
            activeVoucher = null;
            localStorage.removeItem('inside_active_voucher');
            if (typeof showCartToast === 'function') showCartToast(`Đã bỏ chọn mã ${v.code}`);
        } else {
            if (rawSubtotal < v.minOrder) {
                const missing = (v.minOrder - rawSubtotal).toLocaleString('vi-VN');
                if (typeof showCartToast === 'function') {
                    showCartToast(`Đơn hàng cần mua thêm ${missing}đ (tối thiểu ${v.minOrder.toLocaleString('vi-VN')}đ) để áp dụng mã này!`);
                }
                return;
            }
            activeVoucher = v;
            localStorage.setItem('inside_active_voucher', JSON.stringify(v));
            if (typeof showCartToast === 'function') showCartToast(`Đã áp dụng mã ưu đãi ${v.code}`);
        }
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

function applyManualVoucherCheckout() {
    const input = document.getElementById('voucher-input');
    if (!input) return;
    const inputVal = input.value.trim().toUpperCase();
    if (!inputVal) return;

    const voucherList = (typeof availableVouchers !== 'undefined') ? availableVouchers : [];
    const found = voucherList.find(v => v.code.toUpperCase() === inputVal);

    if (found) {
        selectVoucherFromModal(found.code);
    } else {
        showCartToast('Mã giảm giá không tồn tại hoặc đã hết hạn!');
    }
}

/* RENDER TỔNG QUAN ĐƠN HÀNG */
function renderCheckoutSummary() {
    const cartItems = JSON.parse(localStorage.getItem('inside_cart') || '[]');
    const activeVoucher = JSON.parse(localStorage.getItem('inside_active_voucher') || 'null');

    const detailsDiv = document.getElementById('checkout-product-details');
    const totalCountEl = document.getElementById('summary-total-count');
    const subtotalEl = document.getElementById('summary-subtotal');
    const finalTotalEl = document.getElementById('summary-final-total');
    const shippingFeeEl = document.getElementById('summary-shipping-fee');
    const voucherTagEl = document.getElementById('applied-voucher-tag');
    const voucherCodeTextEl = document.getElementById('applied-voucher-code-text');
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

    detailsDiv.innerHTML = cartItems.map(item => {
        const itemOrigPrice = item.originalPrice || Math.round(item.price * 1.2);
        originalSubtotal += itemOrigPrice * item.quantity;
        directDiscount += (itemOrigPrice - item.price) * item.quantity;

        const discountPercent = item.originalPrice ? Math.round((1 - item.price / item.originalPrice) * 100) : 14;

        return `
            <div class="flex gap-3.5 items-center py-2.5 border-b border-slate-50 last:border-0">
                <div class="w-20 sm:w-24 h-20 sm:h-24 bg-[#f8f8f8] rounded-none overflow-hidden shrink-0 p-0">
                    <img src="${item.image}" class="w-full h-full object-cover">
                </div>
                <div class="flex-1 min-w-0 text-sm sm:text-base">
                    <span class="bg-[#f0f0f0] text-slate-600 px-1 py-0.2 text-[9px] font-bold inline-block">INSIDE⁺</span>
                    <h4 class="font-bold text-slate-900 truncate">${item.name}</h4>
                    <p class="text-slate-400 text-[11px]">${item.colorName || 'Đen'} - ${item.productId || 'SK001'} | ${item.size || 'S'}</p>
                    <div class="flex items-center gap-2 pt-0.5">
                        <span class="font-bold text-slate-900">${(item.price * item.quantity).toLocaleString('vi-VN')} đ</span>
                        <span class="text-slate-400 line-through text-[11px]">${(itemOrigPrice * item.quantity).toLocaleString('vi-VN')} đ</span>
                        <span class="bg-slate-100 text-slate-600 px-1 text-[9px] font-bold">-${discountPercent}%</span>
                    </div>
                </div>
                <span class="font-bold text-sm sm:text-base text-slate-800 shrink-0">x ${item.quantity}</span>
            </div>
        `;
    }).join('');

    const currentPriceTotal = originalSubtotal - directDiscount;

    if (activeVoucher && currentPriceTotal >= activeVoucher.minOrder) {
        if (voucherTagEl && voucherCodeTextEl) {
            voucherCodeTextEl.innerText = activeVoucher.code;
            voucherTagEl.classList.remove('hidden');
        }
    } else {
        if (voucherTagEl) voucherTagEl.classList.add('hidden');
    }

    let voucherDiscount = 0;
    let discountBreakdownHtml = `
        <div class="flex justify-between text-slate-600 items-start gap-2">
            <span>Giảm giá trực tiếp</span>
            <span class="font-bold text-red-600 shrink-0">-${directDiscount.toLocaleString('vi-VN')} đ</span>
        </div>
    `;

    if (activeVoucher && currentPriceTotal >= activeVoucher.minOrder) {
        voucherDiscount = activeVoucher.discountType === 'percent'
            ? Math.round((currentPriceTotal * activeVoucher.discountValue) / 100)
            : activeVoucher.discountValue;

        const voucherLabelText = activeVoucher.title
            ? `${activeVoucher.title} (${activeVoucher.desc || activeVoucher.code})`
            : activeVoucher.code;

        discountBreakdownHtml += `
            <div class="flex justify-between text-slate-600 items-start gap-2">
                <span>${voucherLabelText}</span>
                <span class="font-bold text-red-600 shrink-0">-${voucherDiscount.toLocaleString('vi-VN')} đ</span>
            </div>
        `;
    }

    if (discountBreakdownList) {
        discountBreakdownList.innerHTML = discountBreakdownHtml;
    }

    const afterDiscountTotal = Math.max(0, currentPriceTotal - voucherDiscount);

    // Lấy tên Tỉnh/Thành và Phường/Xã người dùng đang chọn
    const provinceSelect = document.getElementById('province');
    const wardSelect = document.getElementById('ward');

    const selectedProvinceText = provinceSelect && provinceSelect.selectedIndex > 0
        ? provinceSelect.options[provinceSelect.selectedIndex].text
        : '';
    const selectedWardText = wardSelect && wardSelect.selectedIndex > 0
        ? wardSelect.options[wardSelect.selectedIndex].text
        : '';

    // Tính phí vận chuyển dựa theo kho cố định (so sánh currentPriceTotal hoặc afterDiscountTotal tùy chính sách freeship của bạn)
    const effectiveShippingFee = typeof calculateShippingFee === 'function'
        ? calculateShippingFee(currentPriceTotal, selectedProvinceText, selectedWardText)
        : ((typeof SHIPPING_CONFIG !== 'undefined' && SHIPPING_CONFIG.defaultFee) ? SHIPPING_CONFIG.defaultFee : 30000);

    if (shippingFeeEl) {
        if (effectiveShippingFee === 0) {
            shippingFeeEl.innerText = 'Miễn phí';
            shippingFeeEl.className = 'font-bold text-blue-600 shrink-0';
        } else {
            shippingFeeEl.innerText = effectiveShippingFee.toLocaleString('vi-VN') + ' đ';
            shippingFeeEl.className = 'font-bold text-slate-900 shrink-0';
        }
    }

    const finalTotal = afterDiscountTotal + effectiveShippingFee;

    if (subtotalEl) subtotalEl.innerText = originalSubtotal.toLocaleString('vi-VN') + ' đ';
    if (finalTotalEl) finalTotalEl.innerText = finalTotal.toLocaleString('vi-VN') + ' đ';
}

document.addEventListener('DOMContentLoaded', () => {
    fetchProvinces();
    renderCheckoutSummary();
    attachSessionInputListeners();
    if (window.lucide) lucide.createIcons();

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