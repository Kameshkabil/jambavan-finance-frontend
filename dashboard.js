let transactionDateFlatpickr = null;

let isEditMode = false;
let editingTransactionId = null;

let editTransactionDate = null;

let filterState = {
    fromDate: "",
    toDate: "",
    type: "both",
    category: "",
    page: 1,
    limit: 10
};

let filteredPdfData = [];

let appliedFilterSummary = {
    fromDate: "",
    toDate: "",
    type: "Both"
};


let fromPicker = null;
let toPicker = null;

let myChart; // global (important to avoid ctx error)
let lastChartData = null;
let currentChartType = "bar"; // bar | line | area

function initDateFilterPickers() {
    if (fromPicker || toPicker) return; // prevent re-init

    fromPicker = flatpickr("#fromDate", {
        dateFormat: "Y-m-d",
        altInput: true,
        altFormat: "F j, Y",
        altInputClass: "form-control",
        maxDate: "today",
        disableMobile: true,
        allowInput: false,
        onChange: function (selectedDates) {
            if (toPicker) {
                toPicker.set("minDate", selectedDates[0]);
            }
        }
    });

    toPicker = flatpickr("#toDate", {
        dateFormat: "Y-m-d",
        altInput: true,
        altFormat: "F j, Y",
        altInputClass: "form-control",
        maxDate: "today",
        disableMobile: true,
        allowInput: false
    });
}

// --- Quick date-range chips (Today / This Week / This Month / Last Month / This Year) ---
function getQuickRange(range) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let from, to;

    switch (range) {
        case "today":
            from = new Date(today);
            to = new Date(today);
            break;
        case "week": {
            const day = today.getDay(); // 0 = Sunday
            const diffToMonday = (day === 0 ? 6 : day - 1);
            from = new Date(today);
            from.setDate(today.getDate() - diffToMonday);
            to = new Date(today);
            break;
        }
        case "month":
            from = new Date(today.getFullYear(), today.getMonth(), 1);
            to = new Date(today);
            break;
        case "lastmonth":
            from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            to = new Date(today.getFullYear(), today.getMonth(), 0); // last day of previous month
            break;
        case "year":
            from = new Date(today.getFullYear(), 0, 1);
            to = new Date(today);
            break;
        default:
            return null;
    }
    return { from, to };
}

document.addEventListener("DOMContentLoaded", () => {
    const chipsContainer = document.getElementById("quickFilterChips");
    if (!chipsContainer) return;

    chipsContainer.addEventListener("click", (e) => {
        const btn = e.target.closest(".quick-chip");
        if (!btn) return;

        chipsContainer.querySelectorAll(".quick-chip").forEach(c => c.classList.remove("active"));
        btn.classList.add("active");

        const range = getQuickRange(btn.dataset.range);
        if (!range) return;

        initDateFilterPickers();

        if (fromPicker) fromPicker.setDate(range.from, true);
        if (toPicker) toPicker.setDate(range.to, true);

        applyDateFilter();
    });
});


const BASE_URL = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
    ? "http://localhost:10000"
    : "https://jambavan-finance-backend.onrender.com";

// 🔹 Load available years
async function loadYears() {
  try {
    const res = await fetch(`${BASE_URL}/api/transactions/years`, {
  headers: {
    Authorization: `Bearer ${localStorage.getItem("token")}`
  }
});

    if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }

    const years = await res.json();

    const select = document.getElementById("yearSelect");
    select.innerHTML = "";

    years.forEach(year => {
      const option = document.createElement("option");
      option.value = year;
      option.textContent = year;
      select.appendChild(option);
    });

    // Default → latest year
    if (years.length > 0) {
      select.value = years[0];
      loadChart(years[0]);
    }

  } catch (err) {
    console.error("Year load error:", err);
  }
}


// 🔹 Load chart data
async function loadChart(year) {
  try {
    
    const res = await fetch(`${BASE_URL}/api/transactions/monthly-chart?year=${year}`, {
  headers: {
    Authorization: `Bearer ${localStorage.getItem("token")}`
  }
});

        if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }
    const data = await res.json();

    renderChart(data);

  } catch (err) {
    console.error("Chart load error:", err);
  }
}

// 🔹 Update ticker-style net summary above the chart
function updateChartSummary(data) {
  const row = document.getElementById("chartSummaryRow");
  const valueEl = document.getElementById("chartSummaryValue");
  const badge = document.getElementById("chartSummaryBadge");
  const pctEl = document.getElementById("chartSummaryPercent");
  if (!row || !valueEl || !badge || !pctEl) return;

  const totalIncome = (data.income || []).reduce((a, b) => a + Number(b || 0), 0);
  const totalExpense = (data.expense || []).reduce((a, b) => a + Number(b || 0), 0);
  const net = totalIncome - totalExpense;
  const pct = totalIncome > 0 ? (net / totalIncome) * 100 : 0;
  const isUp = net >= 0;

  row.style.display = "flex";
  valueEl.textContent = "₹" + Math.round(net).toLocaleString("en-IN");
  badge.classList.remove("up", "down");
  badge.classList.add(isUp ? "up" : "down");
  badge.querySelector("i").className = isUp ? "fa-solid fa-arrow-up" : "fa-solid fa-arrow-down";
  pctEl.textContent = Math.abs(pct).toFixed(1) + "%";
}

// 🔹 Render chart (bar / line / area) — trading-app style
function renderChart(data) {

  const canvas = document.getElementById("financeChart");

  if (!canvas) {
    console.error("Canvas not found");
    return;
  }

  lastChartData = data;
  updateChartSummary(data);

  const ctx = canvas.getContext("2d");

  // Destroy old chart (important)
  if (myChart) {
    myChart.destroy();
  }

  const isBar = currentChartType === "bar";
  const isArea = currentChartType === "area";

  function makeGradient(rgb) {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height || 300);
    gradient.addColorStop(0, `rgba(${rgb}, 0.28)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    return gradient;
  }

  const datasets = [
    {
      label: "Income",
      data: data.income,
      backgroundColor: isBar ? "#16a34a" : (isArea ? makeGradient("22, 163, 74") : "transparent"),
      borderColor: "#16a34a",
      borderWidth: isBar ? 0 : 2.5,
      borderRadius: isBar ? 8 : 0,
      maxBarThickness: 28,
      fill: isArea,
      tension: 0.4,
      pointRadius: isBar ? 0 : 2,
      pointHoverRadius: isBar ? 0 : 6,
      pointBackgroundColor: "#16a34a",
      pointBorderWidth: 0
    },
    {
      label: "Expense",
      data: data.expense,
      backgroundColor: isBar ? "#dc2626" : (isArea ? makeGradient("220, 38, 38") : "transparent"),
      borderColor: "#dc2626",
      borderWidth: isBar ? 0 : 2.5,
      borderRadius: isBar ? 8 : 0,
      maxBarThickness: 28,
      fill: isArea,
      tension: 0.4,
      pointRadius: isBar ? 0 : 2,
      pointHoverRadius: isBar ? 0 : 6,
      pointBackgroundColor: "#dc2626",
      pointBorderWidth: 0
    }
  ];

  myChart = new Chart(ctx, {
    type: isBar ? "bar" : "line",
    data: {
      labels: data.months,
      datasets: datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false, // ⭐ important
      interaction: { mode: "index", intersect: false },
      animation: { duration: 500, easing: "easeOutQuart" },
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            usePointStyle: true,
            boxWidth: 8,
            boxHeight: 8,
            color: "#6b7280",
            font: { size: 12, weight: "600" }
          }
        },
        tooltip: {
          backgroundColor: "#1A1F2B",
          titleColor: "#ffffff",
          bodyColor: "#ffffff",
          padding: 10,
          cornerRadius: 10,
          displayColors: true,
          boxPadding: 4,
          callbacks: {
            label: function(context) {
              return context.dataset.label + ": ₹" + Number(context.raw).toLocaleString("en-IN");
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: "#6b7280" }
        },
        y: {
          grid: { color: "rgba(0,0,0,0.05)" },
          ticks: { color: "#6b7280" }
        }
      }
    }
  });
}

// 🔹 When dropdown changes
document.addEventListener("change", function (e) {
  if (e.target.id === "yearSelect") {
    loadChart(e.target.value);
  }
});

// 🔹 Chart type toggle (Bar / Line / Area)
document.addEventListener("DOMContentLoaded", () => {
  const toggleBtns = document.querySelectorAll(".chart-type-btn");
  toggleBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("active")) return;
      toggleBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentChartType = btn.dataset.chartType;
      if (lastChartData) renderChart(lastChartData);
    });
  });
});

// 🔹 Initial load
document.addEventListener("DOMContentLoaded", () => {
  loadYears();
});

document.getElementById("addTransactionModal")
  .addEventListener("shown.bs.modal", function () {

    // 🔥 DESTROY old instance (critical)
    if (transactionDateFlatpickr) {
        transactionDateFlatpickr.destroy();
        transactionDateFlatpickr = null;
    }

    // 🔥 RECREATE fresh instance
    transactionDateFlatpickr = flatpickr("#transactionDateInput", {
        dateFormat: "Y-m-d",
        altInput: true,
        altFormat: "F j, Y",
        altInputClass: "form-control",
        maxDate: "today",
        allowInput: false,
        disableMobile: true,
    });

    // 🔥 SET DATE AFTER INIT
    if (isEditMode && editTransactionDate) {
        const d = new Date(editTransactionDate);

        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");

        transactionDateFlatpickr.setDate(`${yyyy}-${mm}-${dd}`, true);

    } else {
        transactionDateFlatpickr.setDate(new Date(), true);
    }
});


document.getElementById("addTransactionModal")
  .addEventListener("hidden.bs.modal", () => {
      isEditMode = false;
      editingTransactionId = null;
      editTransactionDate = null;

      // optional UX reset
      document.getElementById("addTransactionForm").reset();

       // ✅ RESET CATEGORY DROPDOWN
      const categorySelect = document.getElementById("transactionCategory");
      categorySelect.innerHTML = `<option value="">Select Category</option>`;

      // ✅ HIDE & RESET NEW CATEGORY INPUT
      const newCategoryInput = document.getElementById("newCategoryInput");
      newCategoryInput.classList.add("d-none");
      newCategoryInput.value = "";

      // ✅ RESET GST FIELDS
      document.getElementById("gstFieldsRow").classList.add("d-none");
      document.getElementById("gstRate").value = "18";
      updateGstPreview();

      document.querySelector('#addTransactionModal .modal-title').innerHTML =
          '<i class="fa-solid fa-circle-plus me-2"></i> Add New Transaction';

      document.querySelector('#addTransactionModal button[type="submit"]')
          .innerText = "Save Transaction";
  });

// --- GST live preview ---
function updateGstPreview() {
    const amount = parseFloat(document.getElementById("transactionAmount").value) || 0;
    const applicable = document.getElementById("gstApplicable").checked;
    const rate = parseFloat(document.getElementById("gstRate").value) || 0;
    const gstAmount = applicable ? Math.round(amount * rate / 100 * 100) / 100 : 0;
    const total = amount + gstAmount;

    document.getElementById("gstAmountPreview").innerText =
        "₹" + gstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    document.getElementById("gstTotalPreview").innerText =
        "₹" + total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

document.getElementById("gstApplicable").addEventListener("change", (e) => {
    document.getElementById("gstFieldsRow").classList.toggle("d-none", !e.target.checked);
    updateGstPreview();
});
document.getElementById("gstRate").addEventListener("change", updateGstPreview);
document.getElementById("transactionAmount").addEventListener("input", updateGstPreview);


// --- Helper Functions (Toasts, Toggles) ---
function showToast(msg, type = 'success') {
    const toastElement = type === 'success' ? document.getElementById("toast") : document.getElementById("danger-toast");
    const msgElement = type === 'success' ? document.getElementById("toastMsg") : document.getElementById("dangerToastMsg");
    
    // This makes sure success toast uses success colors, danger uses danger colors
    if (type === 'danger') {
        toastElement.classList.remove('text-bg-success');
        toastElement.classList.add('text-bg-danger');
    } else {
        toastElement.classList.add('text-bg-success');
        toastElement.classList.remove('text-bg-danger');
    }
    
    msgElement.innerText = msg;
    // Ensure Bootstrap Toast object is created and shown
    if (toastElement) new bootstrap.Toast(toastElement).show(); 
}

function showDangerToast(msg) {
    showToast(msg, 'danger');
}

function togglePasswordVisibility(fieldId, iconId) {
    const field = document.getElementById(fieldId);
    const icon = document.getElementById(iconId);
    if (field.type === "password") {
        field.type = "text";
        icon.classList.remove("fa-eye");
        icon.classList.add("fa-eye-slash");
    } else {
        field.type = "password";
        icon.classList.remove("fa-eye-slash");
        icon.classList.add("fa-eye");
    }
}


function closeSidebar() {
    const sidebar = document.getElementById('sidebarOffcanvas');
    // Ensure the offcanvas instance is correctly handled
    const offcanvasInstance = bootstrap.Offcanvas.getInstance(sidebar) || new bootstrap.Offcanvas(sidebar);
    offcanvasInstance.hide();
}

// In dashboard.js

function showView(viewToShowId, activeLinkId) {
    // 1. Get references to ALL main view elements using both shared classes
    const allViewsTop = document.querySelectorAll('.main-content-top-aligned-view');
    const allViewsCenter = document.querySelectorAll('.main-content-center-aligned-view');

    // 2. Hide all main content views
    allViewsTop.forEach(view => {
        view.style.display = 'none';
    });
    allViewsCenter.forEach(view => {
        view.style.display = 'none';
    });

    // 3. Show the desired view
    const viewToShow = document.getElementById(viewToShowId);
    if (viewToShow) {
        // Use 'flex' since both content containers are designed as flex containers
        viewToShow.style.display = 'flex'; 
    }

    // 4. Update active state of sidebar links 
    const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
    navItems.forEach(item => {
        item.classList.remove('active');
    });

    const activeLink = document.getElementById(activeLinkId);
    if (activeLink) {
        activeLink.classList.add('active');
    }
}

// Sidebar functions using the new core logic
// --- Hash-based routing: URL reflects the current view, so back/forward
// and refresh behave as expected. Sidebar links just set the hash; the
// actual view-switching happens once, in applyRoute(). ---
const ROUTES = {
    dashboard:    { viewId: 'dashboardCenterView',   linkId: 'dashboardLink' },
    transactions: { viewId: 'transactionCenterView', linkId: 'transactionLink' },
    filter:       { viewId: 'dateFilterView',        linkId: 'dateFilterLink' }
};

function applyRoute() {
    const key = (location.hash || '#dashboard').replace('#', '');
    const route = ROUTES[key] || ROUTES.dashboard;

    closeSidebar();
    setTimeout(() => {
        showView(route.viewId, route.linkId);
        if (key === 'filter') {
            initDateFilterPickers();
        }
    }, 300); // Delay for smooth offcanvas close
}

window.addEventListener('hashchange', applyRoute);
document.addEventListener('DOMContentLoaded', applyRoute);

function showDashboardViewFromSidebar() {
    location.hash = 'dashboard';
}

function showTransactionCenterFromSidebar() {
    location.hash = 'transactions';
}

function showDateFilterFromSidebar() {
    location.hash = 'filter';
}



function openTransactionModalFromCenter() {
    isEditMode = false;
    editingTransactionId = null;
    editTransactionDate = null;

    document.getElementById("addTransactionForm").reset();
    document.getElementById("gstFieldsRow").classList.add("d-none");
    document.getElementById("gstRate").value = "18";
    updateGstPreview();

    document.querySelector('#addTransactionModal .modal-title').innerHTML =
        '<i class="fa-solid fa-circle-plus me-2"></i> Add New Transaction';

    document.querySelector('#addTransactionModal button[type="submit"]')
        .innerText = "Save Transaction";

    const modal = new bootstrap.Modal(
        document.getElementById('addTransactionModal')
    );
    modal.show();
}

function toggleProfileMenu() {
    const menu = document.getElementById("profileMenu");
    menu.style.display = menu.style.display === "block" ? "none" : "block";
}

document.addEventListener("click", function(e) {
    const menu = document.getElementById("profileMenu");
    const profile = document.querySelector(".profile-wrapper");
    if (profile && menu && !profile.contains(e.target)) menu.style.display = "none";
});

// --- Auth Check & Data Load ---
const tokenData = JSON.parse(localStorage.getItem("tokenData"));
if (!tokenData) {
    window.location.href = "index.html"; // Uncomment for production
}

// Data population
const profileName = document.getElementById('profileName');
const profileEmail = document.getElementById('profileEmail');
const profileInitial = document.getElementById('profileInitial');
const profileBig = document.getElementById('profileBig');
const themeIcon = document.getElementById('themeIcon');

if (tokenData) {
    profileName.innerText = tokenData.firstname;
    profileEmail.innerText = tokenData.email;
    profileInitial.innerText = tokenData.firstname[0].toUpperCase();
    profileBig.innerText = tokenData.firstname[0].toUpperCase();
}

function logoutAdmin() {
    localStorage.clear();
    window.location.href = "index.html"; // Uncomment for production
}


// --- VALIDATION CORE FUNCTIONS ---
function setError(id, message) {
    const input = document.getElementById(id);
    const feedback = document.getElementById(id + '-feedback');
    input.classList.add('is-invalid');
    feedback.innerText = message;
}

function clearError(id) {
    const input = document.getElementById(id);
    const feedback = document.getElementById(id + '-feedback');
    input.classList.remove('is-invalid');
    feedback.innerText = '';
}

const loader = document.getElementById('loader-container');
// --- CREATE ADMIN LOGIC (Original) ---
function validateCreateAdminForm() {
    let isValid = true;
    const formElements = ["newFirst", "newLast", "newEmail", "newMobile", "newPass"];
    formElements.forEach(clearError);

    const payload = {
        newFirst: document.getElementById("newFirst").value.trim(),
        newLast: document.getElementById("newLast").value.trim(),
        newEmail: document.getElementById("newEmail").value.trim(),
        newMobile: document.getElementById("newMobile").value.trim(),
        newPass: document.getElementById("newPass").value,
    };
    
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/; 
    const mobileRegex = /^[0-9]{10}$/;
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&._-])[A-Za-z\d@$!%*?&._-]{8,}$/;

    if (!payload.newFirst) { setError("newFirst", "First name is required."); isValid = false; }
    if (!payload.newLast) { setError("newLast", "Last name is required."); isValid = false; }
    if (!payload.newEmail) { setError("newEmail", "Email address is required."); isValid = false; } 
    else if (!emailRegex.test(payload.newEmail)) { setError("newEmail", "Please enter a valid email address (e.g., user@domain.com)."); isValid = false; }
    if (!payload.newMobile) { setError("newMobile", "Mobile number is required."); isValid = false; } 
    else if (!mobileRegex.test(payload.newMobile)) { setError("newMobile", "Mobile must be exactly 10 digits."); isValid = false; }
    if (!payload.newPass) { setError("newPass", "Password is required."); isValid = false; } 
    else if (payload.newPass.length < 8) { setError("newPass", "Password must be at least 8 characters long."); isValid = false; } 
    else if (!passwordRegex.test(payload.newPass)) { setError("newPass", "Password must be strong (incl. uppercase, lowercase, number, and special character)."); isValid = false; }

    return isValid ? payload : false;
}

async function createAdmin(e) {
    e.preventDefault();
    const validatedPayload = validateCreateAdminForm();
    if (!validatedPayload) { showDangerToast("Please fix the validation errors."); return; }
    
    const payload = {
        firstname: validatedPayload.newFirst, lastname: validatedPayload.newLast, email: validatedPayload.newEmail,
        mobile: validatedPayload.newMobile, password: validatedPayload.newPass, role: "admin" 
    };

    loader.style.display = 'flex';

    try {
        const token = localStorage.getItem("token");
        if (!token) { 
            showDangerToast("Authentication failed. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return; 
        }

        const res = await fetch(`${BASE_URL}/api/user/register-admin`, { 
            method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
            body: JSON.stringify(payload)
        });

        if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }

        const data = await res.json();
        
        if (res.ok) {
            showToast(`Admin ${payload.firstname} created successfully!`);
            document.getElementById("createAdminForm").reset();
            document.querySelectorAll('#createAdminModal .form-control').forEach(el => el.classList.remove('is-invalid'));
            document.querySelectorAll('#createAdminModal .invalid-feedback').forEach(el => el.innerText = '');

            const modalElement = document.getElementById('createAdminModal');
            const modalInstance = bootstrap.Modal.getInstance(modalElement) || new bootstrap.Modal(modalElement);
            modalInstance.hide();
        } else { showDangerToast(data.message || "Admin creation failed."); }

    } catch (err) { showDangerToast("Network error: Could not reach the server."); } finally{
        loader.style.display = 'none';
    }
}

document.getElementById('createAdminModal').addEventListener('hidden.bs.modal', function () {
    document.getElementById("createAdminForm").reset();
    document.querySelectorAll('#createAdminModal .form-control').forEach(el => el.classList.remove('is-invalid'));
    document.querySelectorAll('#createAdminModal .invalid-feedback').forEach(el => el.innerText = '');
});


function getSelectedTransactionDateISO() {
    if (!transactionDateFlatpickr) return null;

    const date = transactionDateFlatpickr.selectedDates[0];
    if (!date) return null;

    // Create date WITHOUT timezone shift
    return new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        12, 0, 0 // noon avoids DST / timezone issues
    ).toISOString();
}

function clearAllTransactionErrors() {
    ["transactionType", "transactionAmount", "transactionCategory", "transactionDateInput"]
        .forEach(id => {
            const input = document.getElementById(id);
            const feedback = document.getElementById(id + "-feedback");
            if (input) input.classList.remove("is-invalid");
            if (feedback) feedback.innerText = "";
        });
}
document.getElementById("addTransactionModal")
  .addEventListener("shown.bs.modal", function () {
      clearAllTransactionErrors();
  });

function validateAddTransactionForm() {
    let isValid = true;

    const formElements = [
        "transactionType",
        "transactionAmount",
        "transactionCategory",
        "transactionDateInput"
    ];

    formElements.forEach(clearError);

    // 🔥 GET CATEGORY CORRECTLY
    const categorySelect = document.getElementById("transactionCategory");
    const newCategoryInput = document.getElementById("newCategoryInput");

    let finalCategory = "";

    // if (categorySelect.value === "add_new") {
    //     finalCategory = newCategoryInput.value.trim();
    // } else {
    //     finalCategory = categorySelect.value.trim();
    // }

     if (categorySelect.value === "add_new") {
        if (!newCategoryInput.value.trim()) {
            setError("transactionCategory", "Enter new category");
            return false; // stop form
        }
        finalCategory = newCategoryInput.value.trim();
    } else {
        finalCategory = categorySelect.value.trim();
    }

    const payload = {
        type: document.getElementById("transactionType").value,
        amount: parseFloat(document.getElementById("transactionAmount").value),
        category: finalCategory, // ✅ FIXED
        transactionDate: getSelectedTransactionDateISO(),
        notes: document.getElementById("transactionNotes").value.trim(),
        gstApplicable: document.getElementById("gstApplicable").checked,
        gstRate: parseInt(document.getElementById("gstRate").value, 10) || 0
    };

    // VALIDATIONS
    if (!payload.type) {
        setError("transactionType", "Please select a transaction type.");
        isValid = false;
    }

    if (isNaN(payload.amount) || payload.amount <= 0) {
        setError("transactionAmount", "Amount must be a positive number.");
        isValid = false;
    }

    if (!payload.category) {
        setError("transactionCategory", "Category is required.");
        isValid = false;
    }

    if (!payload.transactionDate) {
        setError("transactionDateInput", "Transaction date is required.");
        isValid = false;
    }

    return isValid ? payload : false;
}


async function loadCategoriesByType(type) {
    try {
        const res = await fetch(
            `${BASE_URL}/api/transactions/categories?type=${type}`
        );

        const data = await res.json();

        const categorySelect = document.getElementById("transactionCategory");

        categorySelect.innerHTML = `<option value="">Select Category</option>`;

        data.forEach(cat => {
            const option = document.createElement("option");
            option.value = cat;
            option.textContent = capitalize(cat);
            categorySelect.appendChild(option);
        });

        // Add new option
        const newOption = document.createElement("option");
        newOption.value = "add_new";
        newOption.textContent = "+ Add New Category";
        categorySelect.appendChild(newOption);

    } catch (err) {
        console.error("Category load error", err);
    }
}

const categorySelect = document.getElementById("transactionCategory");
const newCategoryInput = document.getElementById("newCategoryInput");

document.getElementById("transactionType").addEventListener("change", (e) => {
    const type = e.target.value;

    // ✅ RESET FIRST
    categorySelect.innerHTML = `<option value="">Select Category</option>`;
    newCategoryInput.value = "";
    newCategoryInput.classList.add("d-none");

    if (!type) return;

    loadCategoriesByType(type); // load fresh
});

categorySelect.addEventListener("change", () => {
    if (categorySelect.value === "add_new") {
        newCategoryInput.classList.remove("d-none");
        newCategoryInput.focus(); // ✅ auto focus
    } else {
        newCategoryInput.classList.add("d-none");
        newCategoryInput.value = "";
    }
});

async function addTransaction(e) {
    e.preventDefault();
    const payload = validateAddTransactionForm();
    if (!payload) {
        showDangerToast("Please correct the transaction details.");
        return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
        showDangerToast("Authentication failed. Please log in again.");
        logoutAdmin();
        return;
    }

    const url = isEditMode
        ? `${BASE_URL}/api/transactions/${editingTransactionId}`
        : `${BASE_URL}/api/transactions/add`;

    const method = isEditMode ? "PUT" : "POST";

    const submitBtn = document.querySelector('#addTransactionModal button[type="submit"]');
    const originalBtnHtml = submitBtn ? submitBtn.innerHTML : null;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<span class="btn-spinner"></span> ${isEditMode ? "Updating..." : "Saving..."}`;
    }

    try {
        const res = await fetch(url, {
            method,
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });

        if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }

        const data = await res.json();

        if (!res.ok) {
            showDangerToast(data.message || "Transaction failed");
            return;
        }

        showToast(isEditMode ? "Transaction updated successfully" : "Transaction added successfully");

        bootstrap.Modal.getInstance(
            document.getElementById("addTransactionModal")
        ).hide();

        loadOverallSummary();
        fetchTransactions();
        fetchFilteredTransactions();

        isEditMode = false;
        editingTransactionId = null;

    } catch (err) {
        showDangerToast("Network error: Could not save transaction.");
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnHtml;
        }
    }
}


const addTxnForm = document.getElementById("addTransactionForm");
if (addTxnForm) {
  addTxnForm.addEventListener("submit", addTransaction);
}



// --- 🎉 CONFETTI ANIMATION LOGIC (Unchanged) ---
let confetti = [];
let canvas = document.getElementById("partyCanvas");
let ctx = canvas.getContext("2d");
let partyInterval = null;

function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

resizeCanvas();
window.addEventListener("resize", resizeCanvas);

function createConfetti() {
    for (let i = 0; i < 15; i++) {
        confetti.push({
            x: Math.random() * window.innerWidth,
            y: -20,
            w: Math.random() * 8 + 4,
            h: Math.random() * 10 + 6,
            speed: Math.random() * 4 + 2,
            tilt: Math.random() * 10,
            color: `hsl(${Math.random() * 360},100%,50%)`
        });
    }
}

function animateConfetti() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = confetti.length - 1; i >= 0; i--) {
        let p = confetti[i];
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        p.y += p.speed;
        p.x += Math.sin(p.tilt);

        if (p.y > window.innerHeight) confetti.splice(i, 1);
    }
    requestAnimationFrame(animateConfetti);
}

function startConfettiBurst(duration = 3500) {
    confetti = [];
    if (partyInterval) clearInterval(partyInterval);

    partyInterval = setInterval(createConfetti, 120);
    setTimeout(() => clearInterval(partyInterval), duration);
}

animateConfetti();


document.addEventListener("DOMContentLoaded", () => {
    if (!localStorage.getItem("dashboardConfetti")) {
        // startConfettiBurst(3000);
        localStorage.setItem("dashboardConfetti", "true");
    }
});


function renderRecentTransactions(transactions) {
    const empty = document.getElementById("recentEmptyState");
    const tableWrap = document.getElementById("recentTableWrapper");
    const tbody = document.getElementById("recentTransactionTbody");
    const recentAddTrans = document.getElementById("recently-added-transaction");
    recentAddTrans.style.display = "block";

    tbody.innerHTML = "";

    if (!transactions.length) {
        empty.style.display = "block";
        tableWrap.style.display = "none";
        return;
    }

    empty.style.display = "none";
    tableWrap.style.display = "block";

    transactions.forEach(tx => {
        const tr = document.createElement("tr");

        tr.innerHTML = `
            <td>${new Date(tx.transactionDate).toLocaleDateString()}</td>

            <td>
                <span class="badge ${tx.type === 'income' ? 'bg-success' : 'bg-danger'}">
                    ${tx.type}
                </span>
            </td>

            <td>${tx.category}</td>

            <td class="fw-semibold">
                ₹${Number(tx.amount).toLocaleString()}
            </td>

            <td>${tx.notes || '-'}</td>


            <td class="text-end">
                <div class="action-btn-group">
                    <button class="action-btn edit-btn"
                        onclick='openEditTransactionModal(${JSON.stringify(tx)})'>
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="action-btn delete-btn"
                        onclick="deleteTransaction('${tx._id}', this)">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </td>

        `;

        tbody.appendChild(tr);
    });
}


function openEditTransactionModal(tx) {

    isEditMode = true;
    editingTransactionId = tx._id;

    // Change modal title
    document.querySelector('#addTransactionModal .modal-title').innerHTML =
        '<i class="fa-solid fa-pen me-2"></i> Edit Transaction';

    // Fill form values
    document.getElementById("transactionType").value = tx.type;

    // ✅ 🔥 PLACE YOUR CODE HERE (instead of direct .value)
    const categorySelect = document.getElementById("transactionCategory");

    let optionExists = [...categorySelect.options]
        .some(opt => opt.value === tx.category);

    if (!optionExists) {
        const newOption = new Option(tx.category, tx.category);
        categorySelect.add(newOption);
    }

    categorySelect.value = tx.category;

    // Remaining fields
    document.getElementById("transactionAmount").value = tx.amount;
    document.getElementById("transactionNotes").value = tx.notes || '';

    // GST fields
    document.getElementById("gstApplicable").checked = !!tx.gstApplicable;
    document.getElementById("gstFieldsRow").classList.toggle("d-none", !tx.gstApplicable);
    if (tx.gstApplicable) {
        document.getElementById("gstRate").value = tx.gstRate || 0;
    }
    updateGstPreview();

    editTransactionDate = tx.transactionDate;

    // Change button text
    document.querySelector('#addTransactionModal button[type="submit"]')
        .innerText = "Update Transaction";

    // Open modal
    const modal = new bootstrap.Modal(
        document.getElementById("addTransactionModal")
    );
    modal.show();
}

async function deleteTransaction(transactionId, btnEl) {

    if (!confirm("Are you sure you want to delete this transaction?")) {
        return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
        showDangerToast("Authentication failed");
        logoutAdmin();
        return;
    }

    const originalBtnHtml = btnEl ? btnEl.innerHTML : null;
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<span class="btn-spinner btn-spinner-dark"></span>';
    }

    try {
        const res = await fetch(
            `${BASE_URL}/api/transactions/${transactionId}`,
            {
                method: "DELETE",
                headers: {
                    "Authorization": `Bearer ${token}`
                }
            }
        );

        if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }

        const data = await res.json();

        if (!res.ok) {
            showDangerToast(data.message || "Delete failed");
            return;
        }

        showToast("Transaction deleted successfully");

        loadOverallSummary();
        fetchTransactions();
        fetchFilteredTransactions();

    } catch (err) {
        showDangerToast("Network error");
    } finally {
        // On success the row is re-rendered (btnEl is detached, safe no-op);
        // on failure this restores the button so the user can retry.
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = originalBtnHtml;
        }
    }
}


function showTableLoader() {
    document.getElementById("dashboardTableLoader").classList.remove("d-none");
    document.getElementById("FilterTableLoader").classList.remove("d-none");
}

function hideTableLoader() {
    document.getElementById("dashboardTableLoader").classList.add("d-none");
    document.getElementById("FilterTableLoader").classList.add("d-none");
}


document.addEventListener("DOMContentLoaded", loadOverallSummary);

// 🔹 Mobile/desktop notice: show once per device until dismissed
document.addEventListener("DOMContentLoaded", () => {
    const notice = document.getElementById("mobileDesktopNotice");
    if (!notice) return;

    if (!localStorage.getItem("mobileDesktopNoticeDismissed")) {
        notice.classList.remove("d-none");
    }

    notice.addEventListener("closed.bs.alert", () => {
        localStorage.setItem("mobileDesktopNoticeDismissed", "true");
    });
});

// 🔹 Ticker-style count-up animation for stat cards
function formatRupees(value) {
    const sign = value < 0 ? "-" : "";
    return `${sign}₹${Math.abs(Math.round(value)).toLocaleString("en-IN")}`;
}

function animateCountUp(el, target, duration = 700) {
    if (!el) return;
    const startValue = 0;
    const startTime = performance.now();

    function tick(now) {
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
        const current = startValue + (target - startValue) * eased;
        el.innerText = formatRupees(current);
        if (progress < 1) {
            requestAnimationFrame(tick);
        } else {
            el.innerText = formatRupees(target);
        }
    }
    requestAnimationFrame(tick);
}

function loadOverallSummary() {

    const token = localStorage.getItem("token");
   fetch(`${BASE_URL}/api/dashboard/overall-summary`, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
        }
    })
        .then(res => {
            if (res.status === 401) {
                showDangerToast("Session expired. Please log in again.");
                setTimeout(() => logoutAdmin(), 2000);
                return null;
            }
            return res.json();
        })
        .then(data => {
            if (!data) return;
            animateCountUp(document.getElementById("totalIncome"), Number(data.totalIncome) || 0);
            animateCountUp(document.getElementById("totalExpense"), Number(data.totalExpense) || 0);
            animateCountUp(document.getElementById("netBalance"), Number(data.balance) || 0);
        })
        .catch(err => console.error("Dashboard summary error", err));
}

const transactionsPerPage = 10;
let currentPage = 1;
let transactions = []; // full data from backend

async function fetchTransactions() {
    showTableLoader();
    try {
        const res = await fetch(`${BASE_URL}/api/transactions`, {
            headers: {
                Authorization: `Bearer ${localStorage.getItem("token")}`
            }
        });

        if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => logoutAdmin(), 2000);
            return;
        }

        if (!res.ok) throw new Error('Failed to fetch transactions');
        transactions = await res.json();

        // Sort by date descending
        transactions.sort((a, b) => new Date(b.transactionDate) - new Date(a.transactionDate));

        renderTransactions();
    } catch (err) {
        console.error(err);
        document.getElementById('dashboardTransactionTbody').innerHTML = `
            <tr><td colspan="6" class="text-center text-danger">Failed to load transactions</td></tr>
        `;
    }finally {
        hideTableLoader();
    }
}

const isToday = (date) => {
    const d = new Date(date);
    const today = new Date();
    return (
        d.getDate() === today.getDate() &&
        d.getMonth() === today.getMonth() &&
        d.getFullYear() === today.getFullYear()
    );
};

function gstBadgeHtml(tx) {
    if (!tx.gstApplicable) return '';
    const gstAmt = Number(tx.gstAmount || 0).toLocaleString('en-IN');
    return ` <span class="badge bg-info-subtle text-info-emphasis" style="font-size:10px; font-weight:600;" title="GST ${tx.gstRate}% = ₹${gstAmt}">GST ${tx.gstRate}%</span>`;
}

function renderTransactions() {
    const tbody = document.getElementById('dashboardTransactionTbody');
    tbody.innerHTML = '';

    const start = (currentPage - 1) * transactionsPerPage;
    const end = start + transactionsPerPage;
    const pageTransactions = transactions.slice(start, end);

    if (pageTransactions.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="6" class="recent-table-empty">
                <i class="fa-solid fa-receipt"></i>
                No transactions yet
            </td></tr>
        `;
        return;
    }

    // Render rows
    pageTransactions.forEach( tx => {
        tbody.innerHTML += `
            <tr>
                <td>${new Date(tx.transactionDate).toLocaleDateString('en-GB')}
                ${isToday(tx.transactionDate) ? `<span class="today-badge ms-2">Today</span>` : ''}
               </td>
                <td><span class="badge ${tx.type === 'income' ? 'bg-success' : 'bg-danger'}">
                    ${tx.type}
                </span></td>
                <td>${capitalize(tx.category)}</td>
                <td>₹${Number(tx.amount).toLocaleString()}${gstBadgeHtml(tx)}</td>
                <td>${tx.notes || '-'}</td>
                <td class="text-end">
                <div class="action-btn-group">
                    <button class="action-btn edit-btn"
                        onclick='openEditTransactionModal(${JSON.stringify(tx)})'>
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="action-btn delete-btn"
                        onclick="deleteTransaction('${tx._id}', this)">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </td>
            </tr>
        `;
    });

    renderPagination();
}



async function loadFilterCategories(type = "") {
    try {
        showTableLoader();
        let url = `${BASE_URL}/api/transactions/categories`;

        if (type && type !== "both") {
            url += `?type=${type}`;
        }

        const res = await fetch(url, {
            headers: {
                Authorization: `Bearer ${localStorage.getItem("token")}`
            }
        });

        const data = await res.json();

        const select = document.getElementById("filterCategory");
        if (!select) return;

        select.innerHTML = `<option value="">All</option>`;

        data.forEach(cat => {
            const option = document.createElement("option");
            option.value = cat;
            option.textContent = capitalize(cat);
            select.appendChild(option);
        });

    } catch (err) {
        console.error("Category load error:", err);
    }finally{
        hideTableLoader();
    }
}

function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}


let filteredTransactions = [];
let filterCurrentPage = 1;
const filterPerPage = 10;

function applyDateFilter() {
    const from = document.getElementById("fromDate")?.value;
    const to = document.getElementById("toDate")?.value;
    const type = document.getElementById("filterType").value || "both";

  if (!from || !to) {
    showDangerToast("Please select both From and To dates");
    return;
}


    if (from && to && new Date(from) > new Date(to)) {
        showDangerToast("From date cannot be greater than To date");
        return;
    }

    filterState.fromDate = from || "";
    filterState.toDate = to || "";
    filterState.type = type;
    filterState.page = 1;

    fetchFilteredTransactions();
}

async function fetchFilteredTransactions() {
    showTableLoader();
    try {

        appliedFilterSummary = {
            fromDate: document.getElementById("fromDate").value,
            toDate: document.getElementById("toDate").value,
            type: document.getElementById("filterType").value || "Both"
        };

        // const params = new URLSearchParams({
        //     // page: filterState.page,
        //     // limit: filterState.limit,
        //     type: filterState.type
        // });

        // if (filterState.fromDate) params.append("fromDate", filterState.fromDate);
        // if (filterState.toDate) params.append("toDate", filterState.toDate);

        const params = new URLSearchParams();

if (filterState.type && filterState.type !== "both") {
    params.append("type", filterState.type);
}

if (filterState.category) {
    params.append("category", filterState.category);
}

if (filterState.fromDate) {
    params.append("fromDate", filterState.fromDate);
}

if (filterState.toDate) {
    params.append("toDate", filterState.toDate);
}

        const res = await fetch(
            `${BASE_URL}/api/transactions/filter?${params.toString()}`,
            {
                headers: {
                    Authorization: `Bearer ${localStorage.getItem("token")}`
                }
            }
        );

         if (res.status === 401) {
            showDangerToast("Session expired. Please log in again.");
            setTimeout(() => {
                logoutAdmin();
            }, 2000);
            return;
        }

        const result = await res.json();

        if (!res.ok) {
            throw new Error(result.message || "Failed to load");
        }

        filteredPdfData = result.data
        filteredTransactions = result.data; // from backend
        filterCurrentPage = 1;

        if (result.data.length === 0) {
            updateTotalsUI({ income: 0, expense: 0, net: 0 });
        } else {
            const totals = calculateTotals(result.data);
            updateTotalsUI(totals);
        }

        renderGstPnlSummary(result.data);
        renderFilteredTransactions(result.data);

    } catch (err) {
        console.error(err);
        showDangerToast("Failed to load filtered transactions");
    } finally {
        hideTableLoader();
    }
}


function formatDate(dateStr) {
    return dateStr
        ? new Date(dateStr).toLocaleDateString('en-GB')
        : "All";
}

function calculateTotals(data) {
    let income = 0;
    let expense = 0;

    data.forEach(tx => {
        if (tx.type === "income") income += Number(tx.amount);
        if (tx.type === "expense") expense += Number(tx.amount);
    });

    return {
        income,
        expense,
        net: income - expense
    };
}

// --- GST & P&L SUMMARY (Company feature) ---
function calculateGstSummary(data) {
    let gstCollected = 0;
    let gstPaid = 0;

    data.forEach(tx => {
        const gst = Number(tx.gstAmount) || 0;
        if (tx.type === "income") gstCollected += gst;
        else gstPaid += gst;
    });

    return { gstCollected, gstPaid, netPayable: gstCollected - gstPaid };
}

function calculateCategoryBreakdown(data) {
    const map = {};
    data.forEach(tx => {
        const cat = tx.category || "uncategorized";
        if (!map[cat]) map[cat] = { income: 0, expense: 0 };
        if (tx.type === "income") map[cat].income += Number(tx.amount);
        else map[cat].expense += Number(tx.amount);
    });
    return map;
}

function renderGstPnlSummary(data) {
    const card = document.getElementById("gstPnlCard");
    if (!card) return;

    if (!data || data.length === 0) {
        card.style.display = "none";
        return;
    }

    card.style.display = "block";

    const gst = calculateGstSummary(data);
    document.getElementById("gstCollected").innerText = "₹" + gst.gstCollected.toLocaleString("en-IN");
    document.getElementById("gstPaid").innerText = "₹" + gst.gstPaid.toLocaleString("en-IN");
    document.getElementById("gstNetPayable").innerText = "₹" + gst.netPayable.toLocaleString("en-IN");

    const breakdown = calculateCategoryBreakdown(data);
    const tbody = document.getElementById("pnlCategoryTbody");
    tbody.innerHTML = "";

    Object.keys(breakdown).sort().forEach(cat => {
        const row = breakdown[cat];
        const net = row.income - row.expense;
        tbody.innerHTML += `
            <tr>
                <td>${capitalize(cat)}</td>
                <td class="text-end recent-income">₹${row.income.toLocaleString("en-IN")}</td>
                <td class="text-end recent-expense">₹${row.expense.toLocaleString("en-IN")}</td>
                <td class="text-end fw-semibold">₹${net.toLocaleString("en-IN")}</td>
            </tr>
        `;
    });
}

function downloadFilteredExcel() {
    try {
        if (!filteredPdfData || filteredPdfData.length === 0) {
            showDangerToast("No data to export");
            return;
        }

        const rows = filteredPdfData.map(tx => ({
            Date: new Date(tx.transactionDate).toLocaleDateString('en-GB'),
            Type: tx.type,
            Category: tx.category,
            Amount: Number(tx.amount),
            "GST Applicable": tx.gstApplicable ? "Yes" : "No",
            "GST Rate (%)": tx.gstRate || 0,
            "GST Amount": Number(tx.gstAmount) || 0,
            "Total (Amount + GST)": Number(tx.amount) + (Number(tx.gstAmount) || 0),
            Notes: tx.notes || ""
        }));

        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Transactions");
        XLSX.writeFile(workbook, "Jambavan_Transaction_Report.xlsx");

        showToast("Excel report downloaded successfully");
    } catch (e) {
        console.error(e);
        showDangerToast("Failed to download Excel report");
    }
}

function updateTotalsUI(totals) {
    document.getElementById("filterIncome").innerText =
        "Income: ₹" + totals.income.toLocaleString("en-IN");

    document.getElementById("filterExpense").innerText =
        "Expense: ₹" + totals.expense.toLocaleString("en-IN");
}

function downloadFilteredPdf() {
    try {
        const { jsPDF } = window.jspdf;
    const doc = new jsPDF("p", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 14;
    const totals = calculateTotals(filteredPdfData);

    // ===== HEADER =====
    doc.setFontSize(16);
    doc.setFont(undefined, "bold");
    doc.text("Jambavan Transaction Report", pageWidth / 2, 20, { align: "center" });

    doc.setFontSize(10);
    doc.setFont(undefined, "normal");
    doc.setTextColor(30);

    // Type: Both => show Income+Expense
    let typeText = appliedFilterSummary.type.toLowerCase() === "both" ? "Income + Expense" : appliedFilterSummary.type;

    doc.text(
        `Period: ${formatDate(appliedFilterSummary.fromDate)} - ${formatDate(appliedFilterSummary.toDate)}`,
        pageWidth / 2,
        28,
        { align: "center" }
    );

    doc.text(
        `Type: ${typeText.toUpperCase()}  |  Generated: ${new Date().toLocaleDateString('en-GB')}`,
        pageWidth / 2,
        34,
        { align: "center" }
    );

    // ===== DIVIDER =====
    doc.setDrawColor(180);
    doc.line(margin, 38, pageWidth - margin, 38);

    // ===== TABLE DATA =====
    const tableBody = filteredPdfData.map(tx => ([
        new Date(tx.transactionDate).toLocaleDateString('en-GB'),
        tx.type.toUpperCase(),
        tx.category,
        `Rs. ${Number(tx.amount).toLocaleString('en-IN')}`,
        tx.gstApplicable ? `${tx.gstRate}% (Rs. ${Number(tx.gstAmount || 0).toLocaleString('en-IN')})` : "-",
        tx.notes || "-"
    ]));

    // ===== TABLE =====
    doc.autoTable({
        startY: 42,
        head: [["Date", "Type", "Category", "Amount", "GST", "Notes"]],
        body: tableBody,
        theme: "grid",
        styles: {
            fontSize: 9,
            cellPadding: 4,
            textColor: [0, 0, 0],       // black text
            fillColor: [255, 255, 255], // white background
            fontStyle: "normal"
        },
        headStyles: {
            fillColor: [0, 0, 0],
            textColor: 255,
            fontStyle: "bold"
        },
        columnStyles: {
            1: { fontStyle: "bold" }, // Type column bold
            3: { halign: "right", fontStyle: "bold" }, // Amount column bold & right aligned
            4: { halign: "right" } // GST column right aligned
        },
        margin: { left: margin, right: margin },
        pageBreak: 'auto'
    });

    // ===== DIVIDER BEFORE FINANCIAL SUMMARY =====
    let finalY = doc.lastAutoTable.finalY + 6;
    doc.setDrawColor(180);
    doc.line(margin, finalY, pageWidth - margin, finalY);

    finalY += 10;

    // ===== FINANCIAL SUMMARY =====
    doc.setFontSize(11);
    doc.setFont(undefined, "bold");
    doc.setTextColor(30);
    doc.text("Financial Summary", margin, finalY);

    finalY += 8;
    doc.setFontSize(10);
    doc.setFont(undefined, "normal");

    doc.text("Total Income", margin, finalY);
    doc.setFont(undefined, "bold");
    doc.text(`Rs. ${totals.income.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    finalY += 6;
    doc.setFont(undefined, "normal");
    doc.text("Total Expense", margin, finalY);
    doc.setFont(undefined, "bold");
    doc.text(`Rs. ${totals.expense.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    finalY += 8;
    doc.setFont(undefined, "bold");
    doc.text("Net Balance", margin, finalY);
    doc.text(`Rs. ${totals.net.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    // ===== GST SUMMARY =====
    const gstTotals = calculateGstSummary(filteredPdfData);
    finalY += 10;
    doc.setFontSize(11);
    doc.setFont(undefined, "bold");
    doc.text("GST Summary", margin, finalY);

    finalY += 8;
    doc.setFontSize(10);
    doc.setFont(undefined, "normal");
    doc.text("GST Collected (Income)", margin, finalY);
    doc.setFont(undefined, "bold");
    doc.text(`Rs. ${gstTotals.gstCollected.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    finalY += 6;
    doc.setFont(undefined, "normal");
    doc.text("GST Paid (Expense)", margin, finalY);
    doc.setFont(undefined, "bold");
    doc.text(`Rs. ${gstTotals.gstPaid.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    finalY += 8;
    doc.setFont(undefined, "bold");
    doc.text("Net GST Payable", margin, finalY);
    doc.text(`Rs. ${gstTotals.netPayable.toLocaleString('en-IN')}`, pageWidth - margin, finalY, { align: "right" });

    // ===== FOOTER =====
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth / 2, 290, { align: "center" });
    }

    doc.save("Jambavan_Transaction_Report.pdf");
    showToast("Transaction report downloaded successfully");
    } catch(e) {
        showDangerToast("Failed to download transaction report");
    }
}




function renderFilteredTransactions(data) {
    const tbody = document.getElementById("filteredTransactionTbody");
    const pdfBtn = document.getElementById("downloadPdfBtn");
    const excelBtn = document.getElementById("downloadExcelBtn");

    tbody.innerHTML = "";

    if (!data || data.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="recent-table-empty">
                    <i class="fa-solid fa-filter-circle-xmark"></i>
                    No transactions found for this filter
                </td>
            </tr>
        `;
        return;
    }

    pdfBtn.classList.remove("d-none");
    excelBtn.classList.remove("d-none");

    const startIndex = (filterCurrentPage - 1) * filterPerPage;
    const endIndex = startIndex + filterPerPage;
    const paginatedData = data.slice(startIndex, endIndex);

    paginatedData.forEach(tx => {
        tbody.innerHTML += `
            <tr>
              <td>${new Date(tx.transactionDate).toLocaleDateString('en-GB')}</td>
                <td>
                    <span class="badge ${tx.type === 'income' ? 'bg-success' : 'bg-danger'}">
                        ${tx.type}
                    </span>
                </td>
                <td>${capitalize(tx.category)}</td>
                <td class="fw-semibold">₹${Number(tx.amount).toLocaleString()}${gstBadgeHtml(tx)}</td>
                <td>${tx.notes || "-"}</td>
                <td class="text-end">
                <div class="action-btn-group">
                    <button class="action-btn edit-btn"
                        onclick='openEditTransactionModal(${JSON.stringify(tx)})'>
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="action-btn delete-btn"
                        onclick="deleteTransaction('${tx._id}', this)">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </td>
            </tr>
        `;
    });

     renderFilterPagination();
}

function renderFilterPagination() {
    const pagination = document.getElementById('filteredTransactionPagination');
    pagination.innerHTML = '';

    const totalPages = Math.ceil(filteredTransactions.length / filterPerPage);
    if (totalPages <= 1) return;

    // Previous
    const prevLi = document.createElement('li');
    prevLi.classList.add('page-item');
    if (filterCurrentPage === 1) prevLi.classList.add('disabled');

    const prevA = document.createElement('a');
    prevA.classList.add('page-link');
    prevA.href = "#";
    prevA.innerHTML = "&lt;";
    prevA.style.color = filterCurrentPage === 1 ? "#ccc" : "#000";
    prevA.onclick = (e) => {
        e.preventDefault();
        if (filterCurrentPage > 1) goToFilterPage(filterCurrentPage - 1);
    };
    prevLi.appendChild(prevA);
    pagination.appendChild(prevLi);

    // Current page
    const currentLi = document.createElement('li');
    currentLi.classList.add('page-item', 'active');


    const currentA = document.createElement('a');
    currentA.classList.add('page-link');
    currentA.innerText = filterCurrentPage;
    currentA.style.cursor = 'default';
    currentA.style.fontWeight = 'bold';
    currentA.style.backgroundColor = 'var(--brand)';
    currentA.style.color = 'white';
    currentA.style.borderRadius = '6px';
    currentA.style.padding = '4px 10px';
    currentLi.appendChild(currentA);
    pagination.appendChild(currentLi);

    // Next
    const nextLi = document.createElement('li');
    nextLi.classList.add('page-item');
    if (filterCurrentPage === totalPages) nextLi.classList.add('disabled');

    const nextA = document.createElement('a');
    nextA.classList.add('page-link');
    nextA.href = "#";
    nextA.innerHTML = "&gt;";
    nextA.style.color = filterCurrentPage === totalPages ? "#ccc" : "#000";
    nextA.onclick = (e) => {
        e.preventDefault();
        if (filterCurrentPage < totalPages) goToFilterPage(filterCurrentPage + 1);
    };
    nextLi.appendChild(nextA);
    pagination.appendChild(nextLi);
}


function renderPagination() {
    const pagination = document.getElementById('dashboardTransactionPagination');
    pagination.innerHTML = '';

    const totalPages = Math.ceil(transactions.length / transactionsPerPage);

    // Previous arrow
    const prevLi = document.createElement('li');
    prevLi.classList.add('page-item');
    if (currentPage === 1) prevLi.classList.add('disabled');

    const prevA = document.createElement('a');
    prevA.classList.add('page-link');
    prevA.href = "#";
    prevA.innerHTML = "&lt;"; // "<"
    prevA.style.color = currentPage === 1 ? "#ccc" : "#000";
    prevA.onclick = (e) => {
        e.preventDefault();
        if (currentPage > 1) goToPage(currentPage - 1);
    };
    prevLi.appendChild(prevA);
    pagination.appendChild(prevLi);

    // Current page number
    const currentLi = document.createElement('li');
    currentLi.classList.add('page-item');

    const currentA = document.createElement('a');
    currentA.classList.add('page-link');
    currentA.href = "#";
    currentA.innerText = currentPage;
    currentA.style.cursor = 'default';
    currentA.style.fontWeight = 'bold';
    currentA.style.backgroundColor = 'var(--brand)'; // app primary color
    currentA.style.color = 'white';
    currentA.style.borderRadius = '6px';
    currentA.style.padding = '4px 10px';
    currentA.onclick = (e) => e.preventDefault();

    currentLi.appendChild(currentA);
    pagination.appendChild(currentLi);

    // Next arrow
    const nextLi = document.createElement('li');
    nextLi.classList.add('page-item');
    if (currentPage === totalPages) nextLi.classList.add('disabled');

    const nextA = document.createElement('a');
    nextA.classList.add('page-link');
    nextA.href = "#";
    nextA.innerHTML = "&gt;"; // ">"
    nextA.style.color = currentPage === totalPages ? "#ccc" : "#000";
    nextA.onclick = (e) => {
        e.preventDefault();
        if (currentPage < totalPages) goToPage(currentPage + 1);
    };
    nextLi.appendChild(nextA);
    pagination.appendChild(nextLi);
}

function goToFilterPage(page) {
    filterCurrentPage = page;
    renderFilteredTransactions(filteredTransactions);
}


function goToPage(page) {
    currentPage = page;
    renderTransactions();
}

// Init
document.addEventListener('DOMContentLoaded', () => {
    fetchTransactions();
});


document.addEventListener("DOMContentLoaded", () => {

    // Load categories initially
    loadFilterCategories();

    // TYPE CHANGE
    document.getElementById("filterType").addEventListener("change", (e) => {
        filterState.type = e.target.value || "both";

        // Reset category
        filterState.category = "";
        document.getElementById("filterCategory").value = "";

        loadFilterCategories(filterState.type);
        fetchFilteredTransactions();
    });

    // CATEGORY CHANGE
    document.getElementById("filterCategory").addEventListener("change", (e) => {
        filterState.category = e.target.value;
        fetchFilteredTransactions();
    });

    // DATE CHANGE
    document.getElementById("fromDate").addEventListener("change", () => {
        filterState.fromDate = document.getElementById("fromDate").value;
        fetchFilteredTransactions();
    });

    document.getElementById("toDate").addEventListener("change", () => {
        filterState.toDate = document.getElementById("toDate").value;
        fetchFilteredTransactions();
    });

});



