const GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbw7OBrERV77vkaaMubbpDcb4pCsCb63Y8esn0req0XlHnAYhxvHsDGzhWH3mInPQTg3/exec';
const LIFF_ID = '2011796780-42NFl2WH';
const OFFICIAL_LINE_URL = 'https://line.me/R/ti/p/@885xpnyp'; // 官方 LINE 深層跳轉連結

let currentCreatedRowId = null;
let isBoundSuccess = false;
let isBindingInProgress = false;

// 判斷是否為 iOS 裝置 (iPhone / iPad)
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

document.addEventListener('DOMContentLoaded', async function() {
    // 0. 初始化日期選擇器：禁用「今天、過去日期、週六、週日」
    setupDatePickerPicker();

    // 1. 綁定「其他」選項連動顯示/隱藏自訂輸入框的事件
    const otherCheckbox = document.getElementById('otherNeedCheckbox');
    const mainNeedsSelect = document.getElementById('mainNeeds');
    const otherInputContainer = document.getElementById('otherNeedInputContainer');

    function toggleOtherInput() {
        if (!otherInputContainer) return;
        const isChecked = otherCheckbox ? otherCheckbox.checked : false;
        const isSelectOther = mainNeedsSelect ? (mainNeedsSelect.value === '其他' || mainNeedsSelect.value === '其他 (備註)') : false;
        const show = isChecked || isSelectOther;
        otherInputContainer.style.display = show ? 'block' : 'none';
        if (!show) {
            const otherNeedText = document.getElementById('otherNeedText');
            if (otherNeedText) otherNeedText.value = '';
        }
    }

    if (otherCheckbox) {
        otherCheckbox.addEventListener('change', toggleOtherInput);
    }
    if (mainNeedsSelect) {
        mainNeedsSelect.addEventListener('change', toggleOtherInput);
    }

    // 2. 初始化 LIFF SDK
    let liffReady = false;
    if (typeof liff !== 'undefined') {
        try {
            await liff.init({ liffId: LIFF_ID });
            liffReady = true;
            console.log('LIFF 初始化完成');
        } catch (err) {
            console.error('LIFF Init error:', err);
        }
    }

    // 3. 檢查 URL 是否帶有跳轉回來的 bindRowId 參數或暫存單號
    const urlParams = new URLSearchParams(window.location.search);
    const pendingRowId = urlParams.get('bindRowId') || localStorage.getItem('pending_bind_row_id');

    if (pendingRowId && liffReady) {
        if (liff.isLoggedIn() || urlParams.has('code')) {
            currentCreatedRowId = pendingRowId;
            const successModal = document.getElementById('successModal');
            if (successModal) successModal.style.display = 'flex';

            const bindBtn = document.getElementById('lineBindBtn');
            if (bindBtn) {
                bindBtn.removeAttribute('href');
                bindBtn.style.pointerEvents = 'none';
                bindBtn.style.opacity = '0.85';
                bindBtn.innerHTML = '⏳ 綁定處理中，請稍候...';
                bindBtn.onclick = function(evt) {
                    evt.preventDefault();
                    handleLineBindingProcess(bindBtn, currentCreatedRowId);
                };
            }

            // 自動背景執行綁定寫入並發送推播
            await executeAutoBind(pendingRowId);
        }
    }

    initFormSubmit();
});

/* ----------------------------------------------------
   輔助：取得單選或下拉選單的值（相容 radio 與 select）
   ---------------------------------------------------- */
function getChoiceValue(nameOrId) {
    const selectElem = document.getElementById(nameOrId);
    if (selectElem && selectElem.tagName === 'SELECT') {
        return selectElem.value || '';
    }
    const checkedRadio = document.querySelector(`input[name="${nameOrId}"]:checked`);
    return checkedRadio ? checkedRadio.value : '';
}

function getChoiceFirstElement(nameOrId) {
    const selectElem = document.getElementById(nameOrId);
    if (selectElem && selectElem.tagName === 'SELECT') {
        return selectElem;
    }
    return document.querySelector(`input[name="${nameOrId}"]`);
}

/* ----------------------------------------------------
   日期選擇器初始化：跨平台強制使用 Flatpickr 月曆
   ---------------------------------------------------- */
function setupDatePickerPicker() {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    const datePickerConfig = {
        locale: 'zh_tw',
        dateFormat: 'Y-m-d',
        minDate: tomorrow,
        disable: [
            function(date) {
                return (date.getDay() === 0 || date.getDay() === 6);
            }
        ],
        disableMobile: true
    };

    ['bookingDate1', 'bookingDate2', 'bookingDate3'].forEach(id => {
        const elem = document.getElementById(id);
        if (elem && typeof flatpickr !== 'undefined') {
            flatpickr(elem, datePickerConfig);
        }
    });
}

/* ----------------------------------------------------
   日期驗證核心函式 (雙重防呆驗證)
   ---------------------------------------------------- */
function validateBookingDate(dateInput, slotName) {
    if (!dateInput) return false;

    const rawVal = dateInput.value;
    if (!rawVal) {
        showFieldError(dateInput, `請選擇${slotName}的預約日期！`);
        return false;
    }

    const selectedDate = new Date(rawVal + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (selectedDate <= today) {
        showFieldError(dateInput, `${slotName}的日期不可選擇「今天」或「過去日期」，請選擇明天之後的預約日期！`);
        return false;
    }

    const dayOfWeek = selectedDate.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
        showFieldError(dateInput, `${slotName}選擇的日期為週末假日，請選擇平工作日（週一至週五）！`);
        return false;
    }

    return true;
}

/* ----------------------------------------------------
   台灣電話 / 手機格式驗證函式
   ---------------------------------------------------- */
function isValidTaiwanPhone(phoneStr) {
    if (!phoneStr) return false;

    const cleanPhone = phoneStr.trim().replace(/[\s-]/g, '');

    if (/^(\d)\1+$/.test(cleanPhone.split('#')[0].split('分機')[0])) {
        return false;
    }

    const mobileRegex = /^09\d{8}$/;
    if (mobileRegex.test(cleanPhone)) {
        return true;
    }

    const telRegex = /^(02|03|037|04|049|05|06|07|08|082|0836)\d{6,8}(?:(?:#|分機|ext\.?)\d{1,6})?$/i;
    if (telRegex.test(cleanPhone)) {
        return true;
    }

    return false;
}

/* ----------------------------------------------------
   🔥 核心：自定義精準提示氣泡與滑動定位系統
   ---------------------------------------------------- */
function showFieldError(element, message) {
    if (!element) return;

    element.scrollIntoView({ behavior: 'smooth', block: 'center' });

    try {
        element.focus();
    } catch (e) {}

    const existingTooltip = document.getElementById('customFormTooltip');
    if (existingTooltip) existingTooltip.remove();

    const tooltip = document.createElement('div');
    tooltip.id = 'customFormTooltip';
    tooltip.innerHTML = `
        <div style="display: flex; align-items: center; gap: 8px;">
            <i class="fa-solid fa-circle-exclamation" style="font-size: 18px; flex-shrink: 0;"></i>
            <span>${message}</span>
        </div>
    `;

    Object.assign(tooltip.style, {
        position: 'fixed',
        top: '20px',
        left: '50%',
        transform: 'translateX(-50%) translateY(-20px)',
        backgroundColor: '#ff7f00',
        color: '#ffffff',
        padding: '12px 20px',
        borderRadius: '8px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.2)',
        zIndex: '999999',
        fontSize: '15px',
        fontWeight: '500',
        fontFamily: 'inherit',
        opacity: '0',
        transition: 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
        pointerEvents: 'none',
        maxWidth: '90vw',
        textAlign: 'center'
    });

    document.body.appendChild(tooltip);

    requestAnimationFrame(() => {
        tooltip.style.opacity = '1';
        tooltip.style.transform = 'translateX(-50%) translateY(0)';
    });

    const originalBorder = element.style.border;
    const originalBoxShadow = element.style.boxShadow;
    element.style.border = '2px solid #e28743';
    element.style.boxShadow = '0 0 8px rgba(226, 135, 67, 0.35)';

    setTimeout(() => {
        tooltip.style.opacity = '0';
        tooltip.style.transform = 'translateX(-50%) translateY(-20px)';
        setTimeout(() => tooltip.remove(), 300);
        element.style.border = originalBorder;
        element.style.boxShadow = originalBoxShadow;
    }, 3500);
}

/* ----------------------------------------------------
1. 表單提交處理
   ---------------------------------------------------- */
function initFormSubmit() {
    const form = document.getElementById('consultForm');
    if (!form) return;

    form.addEventListener('submit', function(e) {
        e.preventDefault();

        const companyNameInput = document.getElementById('companyName');
        if (!companyNameInput || !companyNameInput.value.trim()) {
            showFieldError(companyNameInput, '請填寫公司名稱！');
            return;
        }

        const industryInput = document.getElementById('industry');
        if (!industryInput || !industryInput.value.trim()) {
            showFieldError(industryInput, '請填寫貴公司的產業類別！');
            return;
        }

        const userNameInput = document.getElementById('userName');
        if (!userNameInput || !userNameInput.value.trim()) {
            showFieldError(userNameInput, '請填寫承辦姓名！');
            return;
        }

        const jobTitleSelect = document.getElementById('jobTitle');
        if (!jobTitleSelect || !jobTitleSelect.value) {
            showFieldError(jobTitleSelect, '請選擇職稱！');
            return;
        }

        const phoneInput = document.getElementById('phone');
        const phoneValue = phoneInput ? String(phoneInput.value).trim() : '';
        if (!phoneInput || !phoneValue) {
            showFieldError(phoneInput, '請填寫聯絡電話！');
            return;
        } else if (!isValidTaiwanPhone(phoneValue)) {
            showFieldError(phoneInput, '請輸入有效的電話號碼（例如：0912345678 或 03-1234567#123）');
            return;
        }

        const emailInput = document.getElementById('email');
        const emailValue = emailInput ? String(emailInput.value).trim() : '';
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailInput || !emailValue) {
            showFieldError(emailInput, '請填寫電子郵件！');
            return;
        } else if (!emailRegex.test(emailValue)) {
            showFieldError(emailInput, '請輸入有效的電子郵件地址！');
            return;
        }

        const companySizeValue = getChoiceValue('companySize');
        if (!companySizeValue) {
            showFieldError(getChoiceFirstElement('companySize'), '請選擇公司規模！');
            return;
        }

        let mainNeedsValue = '';
        const mainNeedsSelectElem = document.getElementById('mainNeeds');
        const otherNeedTextElem = document.getElementById('otherNeedText');
        const customText = otherNeedTextElem ? otherNeedTextElem.value.trim() : '';

        if (mainNeedsSelectElem && mainNeedsSelectElem.tagName === 'SELECT') {
            mainNeedsValue = mainNeedsSelectElem.value || '';
            if ((mainNeedsValue === '其他' || mainNeedsValue === '其他 (備註)') && customText) {
                mainNeedsValue = `${mainNeedsValue}：${customText}`;
            }
        } else {
            const selectedMainNeeds = Array.from(document.querySelectorAll('input[name="mainNeeds"]:checked')).map(cb => {
                if (cb.value === '其他') {
                    return customText ? `其他：${customText}` : '其他';
                }
                return cb.value;
            });
            mainNeedsValue = selectedMainNeeds.join(', ');
        }

        if (!mainNeedsValue) {
            const firstNeed = mainNeedsSelectElem || document.querySelector('input[name="mainNeeds"]');
            showFieldError(firstNeed, '請至少選擇一項「8. 主要需求」！');
            return;
        }

        const selectedHelpIssues = Array.from(document.querySelectorAll('input[name="helpIssues"]:checked')).map(cb => cb.value);
        if (selectedHelpIssues.length === 0) {
            const firstIssue = document.querySelector('input[name="helpIssues"]');
            showFieldError(firstIssue, '請至少選擇一項「9. 希望協助解決的問題」！');
            return;
        }

        const urgencyValue = getChoiceValue('urgency');
        if (!urgencyValue) {
            showFieldError(getChoiceFirstElement('urgency'), '請選擇需求急迫程度！');
            return;
        }

        const bookingDate1 = document.getElementById('bookingDate1');
        const bookingTime1 = document.getElementById('bookingTime1');
        if (!validateBookingDate(bookingDate1, '時段一')) return;
        if (bookingTime1 && !bookingTime1.value) {
            showFieldError(bookingTime1, '請選擇時段一的預約時間！');
            return;
        }

        const bookingDate2 = document.getElementById('bookingDate2');
        const bookingTime2 = document.getElementById('bookingTime2');
        if (!validateBookingDate(bookingDate2, '時段二')) return;
        if (bookingTime2 && !bookingTime2.value) {
            showFieldError(bookingTime2, '請選擇時段二的預約時間！');
            return;
        }

        const bookingDate3 = document.getElementById('bookingDate3');
        const bookingTime3 = document.getElementById('bookingTime3');
        if (!validateBookingDate(bookingDate3, '時段三')) return;
        if (bookingTime3 && !bookingTime3.value) {
            showFieldError(bookingTime3, '請選擇時段三的預約時間！');
            return;
        }

        const consentCheckbox = document.getElementById('consent');
        if (consentCheckbox && !consentCheckbox.checked) {
            showFieldError(consentCheckbox, '請勾選同意個人資料保護條款以繼續提交！');
            return;
        }

        const submitBtn = document.getElementById('submitBtn');
        if (submitBtn) {
            submitBtn.disabled = true;
            const btnSpan = submitBtn.querySelector('span') || submitBtn;
            btnSpan.innerText = '資料處理中...';
        }

        const getBookingStr = (dateId, timeId) => {
            const dElem = document.getElementById(dateId);
            const tElem = document.getElementById(timeId);
            const d = dElem ? dElem.value : '';
            const t = tElem ? tElem.value : '';
            return (d && t) ? `${d} ${t}` : '';
        };

        const descriptionInput = document.getElementById('description');
        const formData = {
            action: 'submitForm',
            companyName: companyNameInput?.value || '',
            userName: userNameInput?.value || '',
            jobTitle: jobTitleSelect?.value || '',
            phone: phoneValue,
            email: emailValue,
            industry: industryInput?.value || '',
            companySize: companySizeValue,
            mainNeeds: mainNeedsValue,
            issues: selectedHelpIssues.join(', '),
            description: descriptionInput?.value || '',
            urgency: urgencyValue,
            pastExperience: getChoiceValue('pastExperience'),
            externalConsultant: getChoiceValue('externalConsultant'),
            booking1: getBookingStr('bookingDate1', 'bookingTime1'),
            booking2: getBookingStr('bookingDate2', 'bookingTime2'),
            booking3: getBookingStr('bookingDate3', 'bookingTime3')
        };

        fetch(GAS_WEB_APP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(formData)
        })
        .then(res => res.json())
        .then(data => {
            if (data.result === 'success') {
                currentCreatedRowId = data.rowId;
                isBoundSuccess = false;
                localStorage.setItem('pending_bind_row_id', currentCreatedRowId);

                const bindBtn = document.getElementById('lineBindBtn');
                if (bindBtn) {
                    bindBtn.removeAttribute('href');
                    bindBtn.style.pointerEvents = 'auto';
                    bindBtn.style.opacity = '1';
                    bindBtn.style.backgroundColor = '#4CAF50';
                    bindBtn.innerHTML = '點此綁定 LINE 接收通知';

                    bindBtn.onclick = function(evt) {
                        evt.preventDefault();
                        handleLineBindingProcess(bindBtn, currentCreatedRowId);
                    };
                }

                const successModal = document.getElementById('successModal');
                if (successModal) successModal.style.display = 'flex';
            } else {
                alert('送出失敗：' + (data.error || '未知錯誤'));
                resetSubmitBtn();
            }
        })
        .catch(err => {
            console.error(err);
            alert('網路連線異常，請重新嘗試。');
            resetSubmitBtn();
        });
    });
}

/* ----------------------------------------------------
2. 綁定處理邏輯
   ---------------------------------------------------- */
async function handleLineBindingProcess(btnElem, rowId) {
    if (!rowId) {
        alert('找不到預約單號，請重新提交表單');
        return;
    }

    if (isBoundSuccess) {
        redirectToOfficialLine();
        return;
    }

    if (isBindingInProgress) return;

    if (btnElem) {
        btnElem.style.pointerEvents = 'none';
        btnElem.style.opacity = '0.85';
        btnElem.innerHTML = '⏳ 綁定處理中，請稍候...';
    }

    if (typeof liff !== 'undefined') {
        const cleanUrl = window.location.origin + window.location.pathname;
        const redirectTarget = `${cleanUrl}?bindRowId=${encodeURIComponent(rowId)}`;

        if (!liff.isLoggedIn()) {
            liff.login({
                redirectUri: redirectTarget,
                botPrompt: 'aggressive'
            });
            return;
        }

        await executeAutoBind(rowId);
    } else {
        alert('LINE SDK 載入失敗，請重新整理頁面');
        if (btnElem) {
            btnElem.style.pointerEvents = 'auto';
            btnElem.style.opacity = '1';
            btnElem.innerHTML = '點此綁定 LINE 接收通知';
        }
    }
}

/* ----------------------------------------------------
3. 背景發送 POST 給 GAS (寫入名稱、User ID + 發推播)
   ---------------------------------------------------- */
async function executeAutoBind(rowId) {
    if (isBindingInProgress) return;
    isBindingInProgress = true;

    const bindBtn = document.getElementById('lineBindBtn');
    try {
        if (!liff.isLoggedIn()) {
            throw new Error('尚未完成 LINE 登入授權');
        }

        const profile = await liff.getProfile();
        const userId = profile.userId;
        const displayName = profile.displayName || '';

        if (!userId) {
            throw new Error('無法取得 LINE User ID');
        }

        const response = await fetch(GAS_WEB_APP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'bindLine',
                rowId: rowId,
                clientUserId: userId,
                displayName: displayName
            })
        });

        const resultData = await response.json();
        if (!resultData || resultData.result !== 'success') {
            throw new Error(resultData?.error || '後端寫入 LINE 綁定失敗');
        }

        localStorage.removeItem('pending_bind_row_id');
        isBoundSuccess = true;

        if (bindBtn) {
            bindBtn.style.pointerEvents = 'auto';
            bindBtn.style.opacity = '1';
            bindBtn.style.backgroundColor = '#00B900';
            bindBtn.innerHTML = '✅ 綁定成功！點此前往官方 LINE';
            bindBtn.onclick = function(e) {
                e.preventDefault();
                redirectToOfficialLine();
            };
        }
    } catch (err) {
        console.error('背景綁定失敗:', err);
        if (bindBtn) {
            bindBtn.style.pointerEvents = 'auto';
            bindBtn.style.opacity = '1';
            bindBtn.style.backgroundColor = '#06C755';
            bindBtn.innerHTML = '點此前往官方 LINE';
            bindBtn.onclick = function(e) {
                e.preventDefault();
                redirectToOfficialLine();
            };
        }
        alert('LINE 綁定未完成（' + (err.message || '請確認已授權 LINE 帳號') + '），您仍可點選下方按鈕前往官方 LINE。');
    } finally {
        isBindingInProgress = false;
    }
}

/* ----------------------------------------------------
4. 跳轉至官方 LINE 帳號
   ---------------------------------------------------- */
function redirectToOfficialLine() {
    try {
        if (typeof liff !== 'undefined' && liff.isInClient() && typeof liff.openWindow === 'function') {
            liff.openWindow({
                url: OFFICIAL_LINE_URL,
                external: false
            });
            return;
        }
    } catch (e) {
        console.warn('liff.openWindow 失敗，改用一般跳轉:', e);
    }
    window.location.href = OFFICIAL_LINE_URL;
}

function resetSubmitBtn() {
    const submitBtn = document.getElementById('submitBtn');
    if (submitBtn) {
        submitBtn.disabled = false;
        const btnText = submitBtn.querySelector('span') || submitBtn;
        btnText.innerText = '送出申請';
    }
}
