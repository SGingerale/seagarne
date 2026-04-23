// =========================
// ここを書き換える
// =========================
const SUPABASE_URL = "https://pioryyjdtlegcvlkdzpf.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBpb3J5eWpkdGxlZ2N2bGtkenBmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NDc4MTMsImV4cCI6MjA5MjUyMzgxM30.JSHXnrksvR13CqEiKWdwU1cJ94VQZ8a-fMjuOMd8cHs";
const BUCKET_NAME = "timeline-images";
const MAX_IMAGES = 4;
const MAX_TEXT_LENGTH = 500;
const OTP_COOLDOWN_SECONDS = 60;
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

// デバッグ用。不要になったら消してOK
window.supabase = supabase;

// =========================
// DOM
// =========================
const authPanel = document.getElementById("authPanel");
const sessionPanel = document.getElementById("sessionPanel");
const composerPanel = document.getElementById("composerPanel");
const recentPanel = document.getElementById("recentPanel");

const emailInput = document.getElementById("emailInput");
const otpInput = document.getElementById("otpInput");
const sendOtpBtn = document.getElementById("sendOtpBtn");
const verifyOtpBtn = document.getElementById("verifyOtpBtn");
const logoutBtn = document.getElementById("logoutBtn");

const authStatus = document.getElementById("authStatus");
const sessionInfo = document.getElementById("sessionInfo");

const textInput = document.getElementById("textInput");
const textCount = document.getElementById("textCount");
const imageInput = document.getElementById("imageInput");
const previewGrid = document.getElementById("previewGrid");
const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");
const postStatus = document.getElementById("postStatus");

const reloadRecentBtn = document.getElementById("reloadRecentBtn");
const recentList = document.getElementById("recentList");

/** @type {{ file: File, blob: Blob, previewUrl: string, width: number, height: number, sizeText: string }[]} */
let compressedImages = [];

let resendTimerId = null;
let resendRemaining = 0;
let isInitializing = false;
let isLoadingRecentPosts = false;

// =========================
// utils
// =========================
function setStatus(el, text, type = "") {
  el.textContent = text;
  el.className = "status" + (type ? ` ${type}` : "");
}

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(dateString) {
  const d = new Date(dateString);
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function bytesToReadable(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

function updateTextCount() {
  const len = textInput.value.length;
  textCount.textContent = String(len);
}

function revokePreviewUrls() {
  compressedImages.forEach((item) => {
    URL.revokeObjectURL(item.previewUrl);
  });
}

function resetComposer() {
  textInput.value = "";
  imageInput.value = "";
  revokePreviewUrls();
  compressedImages = [];
  previewGrid.innerHTML = "";
  updateTextCount();
  setStatus(postStatus, "");
}

function renderPreview() {
  previewGrid.innerHTML = "";

  compressedImages.forEach((item, index) => {
    const div = document.createElement("div");
    div.className = "preview-item";
    div.innerHTML = `
      <img src="${item.previewUrl}" alt="preview ${index + 1}">
      <div class="preview-meta">
        ${item.width}×${item.height}<br>
        ${item.sizeText}
      </div>
    `;
    previewGrid.appendChild(div);
  });
}

function dataUrlToImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function compressImageToWebp(
  file,
  {
    maxWidth = 1600,
    maxHeight = 1600,
    quality = 0.68,
  } = {}
) {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await dataUrlToImage(dataUrl);

  let { width, height } = img;
  const ratio = Math.min(1, maxWidth / width, maxHeight / height);

  const targetWidth = Math.round(width * ratio);
  const targetHeight = Math.round(height * ratio);

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const blob = await new Promise((resolve) => {
    canvas.toBlob(resolve, "image/webp", quality);
  });

  if (!blob) {
    throw new Error("画像の圧縮に失敗した。");
  }

  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    width: targetWidth,
    height: targetHeight,
    sizeText: bytesToReadable(blob.size),
  };
}

async function uploadImage(blob, userId) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const random = crypto.randomUUID();

  const path = `${userId}/${yyyy}/${mm}/${random}.webp`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(path, blob, {
      contentType: "image/webp",
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data: publicUrlData } = supabase.storage
    .from(BUCKET_NAME)
    .getPublicUrl(path);

  return publicUrlData.publicUrl;
}

function renderRecentPosts(posts) {
  if (!posts.length) {
    recentList.innerHTML = `<div class="muted">まだ投稿がない。</div>`;
    return;
  }

  recentList.innerHTML = posts
    .map((post) => {
      const images = Array.isArray(post.image_urls) ? post.image_urls : [];
      return `
        <article class="recent-item">
          <div class="recent-time">${formatDate(post.created_at)}</div>
          <div class="recent-text">${escapeHtml(post.text || "")}</div>
          ${
            images.length
              ? `<div class="recent-images">
                  ${images
                    .map(
                      (url) =>
                        `<img src="${url}" alt="posted image" loading="lazy">`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </article>
      `;
    })
    .join("");
}

async function loadRecentPosts() {
  if (isLoadingRecentPosts) return;
  isLoadingRecentPosts = true;

  try {
    const { data, error } = await supabase
      .from("posts")
      .select("id, created_at, text, image_urls")
      .order("created_at", { ascending: false })
      .limit(10);

    console.log("recent posts:", data, error);

    if (error) throw error;
    renderRecentPosts(data || []);
  } catch (error) {
    console.error("loadRecentPosts failed:", error);
    recentList.innerHTML = `<div class="muted">投稿の読み込みに失敗した。</div>`;
    throw error;
  } finally {
    isLoadingRecentPosts = false;
  }
}

function showLoggedOutUI() {
  authPanel.classList.remove("hidden");
  sessionPanel.classList.add("hidden");
  composerPanel.classList.add("hidden");
  recentPanel.classList.add("hidden");
}

function showLoggedInUI(email = "ログイン中") {
  authPanel.classList.add("hidden");
  sessionPanel.classList.remove("hidden");
  composerPanel.classList.remove("hidden");
  recentPanel.classList.remove("hidden");
  sessionInfo.textContent = email;
}

function applySessionToUI(session) {
  if (session?.user) {
    showLoggedInUI(session.user.email || "ログイン中");
  } else {
    showLoggedOutUI();
  }
}

async function refreshSessionUI() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  console.log("refreshSessionUI:", { session, error });

  applySessionToUI(session);

  if (session?.user) {
    try {
      await loadRecentPosts();
    } catch (error) {
      setStatus(postStatus, error.message || "投稿の読み込みに失敗した。", "error");
    }
  }
}

function setSendOtpButtonState() {
  if (resendRemaining > 0) {
    sendOtpBtn.disabled = true;
    sendOtpBtn.textContent = `再送まで ${resendRemaining}秒`;
  } else {
    sendOtpBtn.disabled = false;
    sendOtpBtn.textContent = "認証コードを送る";
  }
}

function startOtpCooldown(seconds = OTP_COOLDOWN_SECONDS) {
  if (resendTimerId) {
    clearInterval(resendTimerId);
    resendTimerId = null;
  }

  resendRemaining = seconds;
  setSendOtpButtonState();

  resendTimerId = window.setInterval(() => {
    resendRemaining -= 1;

    if (resendRemaining <= 0) {
      clearInterval(resendTimerId);
      resendTimerId = null;
      resendRemaining = 0;
    }

    setSendOtpButtonState();
  }, 1000);
}

async function init() {
  if (isInitializing) return;
  isInitializing = true;

  try {
    updateTextCount();
    setSendOtpButtonState();

    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    console.log("init session:", { session, error });

    applySessionToUI(session);

    if (session?.user) {
      await loadRecentPosts();
    }
  } catch (error) {
    console.error("init failed:", error);
    showLoggedOutUI();
  } finally {
    isInitializing = false;
  }
}

// =========================
// events
// =========================
textInput.addEventListener("input", updateTextCount);

sendOtpBtn.addEventListener("click", async () => {
  const email = emailInput.value.trim();

  if (!email) {
    setStatus(authStatus, "メールアドレスを入れて。", "error");
    return;
  }

  if (resendRemaining > 0) {
    setStatus(authStatus, `あと${resendRemaining}秒待って。`, "error");
    return;
  }

  sendOtpBtn.disabled = true;
  verifyOtpBtn.disabled = true;
  setStatus(authStatus, "送信中…");

  try {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) throw error;

    setStatus(authStatus, "認証コードを送った。メールを見て。", "ok");
    startOtpCooldown();
  } catch (error) {
    console.error("send otp failed:", error);
    setStatus(authStatus, error.message || "送信に失敗した。", "error");
    resendRemaining = 0;
    setSendOtpButtonState();
  } finally {
    verifyOtpBtn.disabled = false;
  }
});

verifyOtpBtn.addEventListener("click", async () => {
  const email = emailInput.value.trim();
  const token = otpInput.value.trim();

  if (!email || !token) {
    setStatus(authStatus, "メールアドレスと認証コードを入れて。", "error");
    return;
  }

  verifyOtpBtn.disabled = true;
  setStatus(authStatus, "確認中…");

  try {
    const { error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });

    if (error) throw error;

    setStatus(authStatus, "ログインできた。", "ok");
    otpInput.value = "";
    await refreshSessionUI();
  } catch (error) {
    console.error("verify otp failed:", error);
    setStatus(authStatus, error.message || "ログインに失敗した。", "error");
  } finally {
    verifyOtpBtn.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    await supabase.auth.signOut();
    setStatus(authStatus, "");
    applySessionToUI(null);
  } catch (error) {
    console.error("logout failed:", error);
    setStatus(authStatus, error.message || "ログアウトに失敗した。", "error");
  }
});

imageInput.addEventListener("change", async (event) => {
  const files = Array.from(event.target.files || []);

  if (!files.length) {
    revokePreviewUrls();
    compressedImages = [];
    renderPreview();
    return;
  }

  if (files.length > MAX_IMAGES) {
    imageInput.value = "";
    revokePreviewUrls();
    compressedImages = [];
    renderPreview();
    setStatus(postStatus, `画像は最大${MAX_IMAGES}枚まで。`, "error");
    return;
  }

  submitBtn.disabled = true;
  setStatus(postStatus, "画像を圧縮中…");

  try {
    revokePreviewUrls();
    compressedImages = [];

    for (const file of files) {
      const compressed = await compressImageToWebp(file);
      compressedImages.push({ file, ...compressed });
    }

    renderPreview();
    setStatus(postStatus, "画像を準備した。", "ok");
  } catch (error) {
    console.error("compress failed:", error);
    compressedImages = [];
    renderPreview();
    setStatus(postStatus, error.message || "画像処理に失敗した。", "error");
  } finally {
    submitBtn.disabled = false;
  }
});

resetBtn.addEventListener("click", () => {
  resetComposer();
});

submitBtn.addEventListener("click", async () => {
  const text = textInput.value.trim();

  if (!text && compressedImages.length === 0) {
    setStatus(postStatus, "本文か画像、どっちかは入れて。", "error");
    return;
  }

  if (text.length > MAX_TEXT_LENGTH) {
    setStatus(postStatus, `本文は${MAX_TEXT_LENGTH}文字以内にして。`, "error");
    return;
  }

  submitBtn.disabled = true;
  setStatus(postStatus, "投稿中…");

  try {
    console.log("submit start");

    const user = await getCurrentUser();
    console.log("current user:", user);

    if (!user) {
      throw new Error("ログイン状態が切れてる。もう一度入り直して。");
    }

    const imageUrls = [];
    for (const item of compressedImages) {
      console.log("uploading image...");
      const publicUrl = await uploadImage(item.blob, user.id);
      imageUrls.push(publicUrl);
    }

    console.log("inserting post...", { text, imageUrls });

    const { error } = await supabase.from("posts").insert([
      {
        text,
        image_urls: imageUrls,
        published: true,
      },
    ]);

    if (error) throw error;

    console.log("insert done");

    setStatus(postStatus, "投稿できた。", "ok");
    resetComposer();
    await loadRecentPosts();
  } catch (error) {
    console.error("submit failed:", error);
    setStatus(postStatus, error.message || "投稿に失敗した。", "error");
  } finally {
    submitBtn.disabled = false;
  }
});

reloadRecentBtn.addEventListener("click", async () => {
  reloadRecentBtn.disabled = true;

  try {
    await loadRecentPosts();
  } catch (error) {
    console.error("reload recent failed:", error);
    setStatus(postStatus, error.message || "再読み込みに失敗した。", "error");
  } finally {
    reloadRecentBtn.disabled = false;
  }
});

supabase.auth.onAuthStateChange((event, session) => {
  console.log("auth state changed:", event, session);

  applySessionToUI(session);

  if (session?.user) {
    setTimeout(() => {
      loadRecentPosts().catch((error) => {
        console.error("loadRecentPosts after auth change failed:", error);
        setStatus(postStatus, error.message || "投稿の読み込みに失敗した。", "error");
      });
    }, 0);
  }
});

// =========================
// init
// =========================
init();