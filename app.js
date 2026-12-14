// FAST PRINT PORTAL frontend. Secure wallet changes happen only in SQL RPC functions.
const cfg = window.APP_CONFIG || {};
let sb = null, user = null, profile = null, services = [], settings = {}, orders = [];

const $ = id => document.getElementById(id);
const money = n => "₹" + Number(n || 0).toFixed(2);
const msg = (id, t, ok = false) => $(id).innerHTML = `<span class="${ok ? 'ok' : 'err'}">${t}</span>`;

function configured() {
  return cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_URL.includes("YOUR-");
}

function showAuth(which) {
  $("loginForm").classList.toggle("hide", which !== "login");
  $("signupForm").classList.toggle("hide", which !== "signup");
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.auth === which));
}

document.querySelectorAll(".tab").forEach(b => b.onclick = () => showAuth(b.dataset.auth));

function page(id) {
  document.querySelectorAll(".page").forEach(p => p.classList.add("hide"));
  $(id).classList.remove("hide");
  document.querySelectorAll(".nav [data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === id));
}

document.querySelectorAll(".nav [data-page]").forEach(b => b.onclick = () => page(b.dataset.page));
$("logout").onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function init() {
  if (!configured()) {
    msg("authMsg", "Backend अभी connect नहीं है। config.js में Supabase की जानकारी भरें।");
    return;
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    user = session.user;
    await loadApp();
    if (user) { const { data: profile } = await sb.from('profiles').select('role').eq('id', user.id).single(); if (profile?.role === 'admin') { window.location.href = '/admin.html'; } else { window.location.href = '/retailer.html'; } }"
  }
  sb.auth.onAuthStateChange(async (_e, s) => {
    if (s && !user) {
      user = s.user;
      await loadApp();
    } else if (!s) {
      user = null;
      profile = null;
      $("auth").classList.remove("hide");
      $("app").classList.add("hide");
    }
  });
}

$("loginForm").onsubmit = async e => {
  e.preventDefault();
  let { error } = await sb.auth.signInWithPassword({
    email: $("loginEmail").value,
    password: $("loginPass").value
  });
  msg("authMsg", error?.message || "Login हो रहा है...", !error);
};

$("signupForm").onsubmit = async e => {
  e.preventDefault();
  let { error } = await sb.auth.signUp({
    email: $("signupEmail").value,
    password: $("signupPass").value,
    options: {
      data: {
        full_name: $("fullName").value,
        shop_name: $("shopName").value,
        mobile: $("mobile").value
      }
    }
  });
  if (error) return msg("authMsg", error.message);
  msg("authMsg", "Registration दर्ज हुई। Email confirmation के बाद Admin approval जरूरी है।", true);
};

async function loadApp() {
  $("auth").classList.add("hide");
  $("app").classList.remove("hide");
  let { data: p, error } = await sb.from("profiles").select("*").eq("id", user.id).single();
  if (error) {
    $("accountNotice").classList.remove("hide");
    $("accountNotice").textContent = "Profile अभी तैयार नहीं है। Admin SQL setup जाँचें।";
    return;
  }
  profile = p;
  $("hello").textContent = "नमस्ते, " + (p.full_name || "Retailer");
  $("roleLabel").textContent = p.role === "admin" ? "Admin" : "Retailer";
  $("status").textContent = p.status === "active" ? "Active" : "Approval Pending";
  $("topUser").textContent = user.email;
  $("adminNav").classList.toggle("hide", p.role !== "admin");

  if (p.status !== "active" && p.role !== "admin") {
    $("accountNotice").classList.remove("hide");
    $("accountNotice").textContent = "आपका अकाउंट Admin approval के बाद चालू होगा।";
  } else {
    $("accountNotice").classList.add("hide");
  }
  await refresh();
}

async function refresh() {
  let [{ data: s }, { data: o }, { data: w }, { data: st }] = await Promise.all([
    sb.from("services").select("*").eq("active", true).order("name"),
    sb.from("orders").select("*").order("created_at", { ascending: false }),
    sb.from("wallets").select("balance").eq("user_id", user.id).maybeSingle(),
    sb.from("settings").select("*")
  ]);

  services = s || [];
  orders = o || [];
  settings = Object.fromEntries((st || []).map(x => [x.key, x.value]));
  let bal = w?.balance || 0;

  $("balance").textContent = money(bal);
  $("walletBalance").textContent = money(bal);
  $("orderCount").textContent = orders.length;
  $("dashServices").innerHTML = services.slice(0, 6).map(s => serviceCard(s)).join("");
  $("serviceList").innerHTML = services.map(s => serviceCard(s)).join("");
  $("myOrders").innerHTML = orders.length
    ? orders.map(o => row(`${o.service_name} • ${o.customer_name}`, money(o.amount), o.status)).join("")
    : "अभी कोई Order नहीं";

  $("qrArea").innerHTML = settings.qr_url
    ? `<img src="${esc(settings.qr_url)}" alt="Admin UPI QR">`
    : "Admin ने QR Code नहीं लगाया है";
  $("upiText").textContent = settings.upi_id ? "UPI ID: " + settings.upi_id : "";
  $("myRecharges").innerHTML = await rechargeRows(false);

  if (profile.role === "admin") await loadAdmin();
}

function serviceCard(s) {
  return `<div class="service"><strong>${esc(s.name)}</strong><span class="price">${money(s.price)}</span><button class="primary" onclick="requestService('${s.id}')">काम का अनुरोध</button></div>`;
}

function row(a, b, c, buttons = "") {
  return `<div class="tableRow"><span>${esc(a)}<br><small>${esc(c || "")}</small></span><b>${esc(b)}</b><div>${buttons}</div></div>`;
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

window.requestService = async id => {
  if (profile.status !== "active" && profile.role !== "admin") {
    return alert("Admin approval के बाद सेवा इस्तेमाल कर पाएँगे।");
  }
  let name = prompt("ग्राहक का नाम / काम का विवरण लिखें");
  if (!name) return;
  let { error } = await sb.rpc("create_service_order", { p_service_id: id, p_customer_name: name });
  if (error) alert(error.message);
  else {
    alert("Order दर्ज हुआ।");
    await refresh();
  }
};

$("submitRecharge").onclick = async () => {
  let amount = Number($("rechargeAmount").value), utr = $("utr").value.trim();
  if (amount < 10 || !utr) return msg("walletMsg", "कम से कम ₹10 और UTR नंबर भरें।");
  let { error } = await sb.from("recharge_requests").insert({ user_id: user.id, amount, utr });
  msg("walletMsg", error?.message || "Request Admin को भेज दी गई।", !error);
  if (!error) {
    $("rechargeAmount").value = "";
    $("utr").value = "";
    await refresh();
  }
};

async function rechargeRows(admin) {
  let q = sb.from("recharge_requests").select("*,profiles(full_name,shop_name)").order("created_at", { ascending: false });
  if (!admin) q = q.eq("user_id", user.id);
  let { data } = await q;
  return (data || []).map(r => row(
    `${r.profiles?.shop_name || r.profiles?.full_name || "Retailer"} • ${r.utr}`,
    money(r.amount),
    r.status,
    admin && r.status === "pending"
      ? `<button onclick="approveRecharge('${r.id}')">Approve</button><button class="red" onclick="rejectRecharge('${r.id}')">Reject</button>`
      : ""
  )).join("") || "कोई Request नहीं";
}

async function loadAdmin() {
  let { data: ret } = await sb.from("profiles").select("*").order("created_at", { ascending: false });
  $("adminRetailers").innerHTML = (ret || []).map(r => row(
    `${r.full_name} • ${r.shop_name} • ${r.mobile}`,
    r.status,
    r.role,
    r.role !== "admin"
      ? `<button onclick="activateRetailer('${r.id}')">Activate</button><button class="red" onclick="deactivateRetailer('${r.id}')">Deactivate</button>`
      : ""
  )).join("");

  $("adminPending").innerHTML = await rechargeRows(true);
  $("adminOrders").innerHTML = orders.map(o => row(`${o.service_name} • ${o.customer_name}`, money(o.amount), o.status)).join("") || "कोई Order नहीं";

  let { data: allServices } = await sb.from("services").select("*").order("name");
  $("adminServiceList").innerHTML = (allServices || []).map(s => row(
    s.name,
    money(s.price),
    s.active ? "Active" : "Disabled",
    `<button onclick="editService('${s.id}',${s.price})">Rate बदलें</button><button class="red" onclick="toggleService('${s.id}',${!s.active})">${s.active ? 'Disable' : 'Enable'}</button>`
  )).join("");

  $("setUpi").value = settings.upi_id || "";
  $("setQr").value = settings.qr_url || "";
}

window.approveRecharge = async id => {
  let { error } = await sb.rpc("admin_approve_recharge", { p_request_id: id });
  alert(error?.message || "Recharge approve हुआ");
  await refresh();
};

window.rejectRecharge = async id => {
  let { error } = await sb.rpc("admin_reject_recharge", { p_request_id: id });
  alert(error?.message || "Request reject हुई");
  await refresh();
};

window.activateRetailer = async id => {
  let { error } = await sb.rpc("admin_set_retailer_status", { p_user_id: id, p_status: "active" });
  alert(error?.message || "Retailer Active");
  await refresh();
};

window.deactivateRetailer = async id => {
  let { error } = await sb.rpc("admin_set_retailer_status", { p_user_id: id, p_status: "inactive" });
  alert(error?.message || "Retailer Deactivated");
  await refresh();
};

window.editService = async (id, old) => {
  let n = Number(prompt("नया Service Rate (₹)", old));
  if (!Number.isFinite(n) || n < 0) return;
  let { error } = await sb.from("services").update({ price: n }).eq("id", id);
  alert(error?.message || "Rate update हुआ");
  await refresh();
};

window.toggleService = async (id, active) => {
  let { error } = await sb.from("services").update({ active }).eq("id", id);
  alert(error?.message || "Updated");
  await refresh();
};

$("saveSettings").onclick = async () => {
  for (let [key, value] of [["upi_id", $("setUpi").value.trim()], ["qr_url", $("setQr").value.trim()]]) {
    let { error } = await sb.from("settings").upsert({ key, value }, { onConflict: "key" });
    if (error) return msg("settingsMsg", error.message);
  }
  msg("settingsMsg", "UPI Settings Save हुई।", true);
  await refresh();
};

$("addService").onclick = async () => {
  let name = $("newService").value.trim(), price = Number($("newServicePrice").value);
  if (!name || price < 0) return msg("serviceMsg", "नाम और सही Rate भरें");
  let { error } = await sb.from("services").insert({ name, price });
  msg("serviceMsg", error?.message || "Service जोड़ दी गई", !error);
  if (!error) {
    $("newService").value = "";
    $("newServicePrice").value = "";
    await refresh();
  }
};

init();
