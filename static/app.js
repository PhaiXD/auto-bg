/**
 * auto-bg — Frontend Application
 * ================================
 * SPA logic for background removal (Dicut) and AI background generation (Add BG).
 *
 * Architecture:
 *   - State object holds all app data
 *   - render*() functions declaratively update the DOM from state
 *   - Event delegation on dynamic containers
 *   - localStorage for API key persistence
 *   - processedImages[] array for bulk cross-tab flow
 */

(function () {
    "use strict";

    // ═══════════════════════════════════════════
    //  Shorthand helpers
    // ═══════════════════════════════════════════

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);


    // ═══════════════════════════════════════════
    //  Constants
    // ═══════════════════════════════════════════

    /** System default prompt — pre-filled in the textarea. */
    const DEFAULT_PROMPT =
        "Design a seamless white background that perfectly matches the existing image. " +
        "Ensure the lighting and shadows blend naturally. Make it visually beautiful, " +
        "highly photorealistic, with perfectly accurate real-world scale and proportions.";


    // ═══════════════════════════════════════════
    //  Application State
    // ═══════════════════════════════════════════

    let fileIdCounter = 0;

    const state = {
        currentView: "dicut",   // "dicut" | "addbg"

        // ── Dicut queue ──
        // Each entry: { id, file, name, size, originalUrl, resultBase64, status, error }
        //   status: "pending" | "processing" | "done" | "error"
        files: [],
        isProcessing: false,

        // ── Add BG: bulk image gallery ──
        // processedImages holds all images sent from Dicut (or uploaded directly).
        // Each entry: { id, name, blob, url, base64, resultBase64, genStatus, genError }
        //   genStatus: "pending" | "generating" | "done" | "error"
        processedImages: [],
        isBatchGenerating: false,
        batchProgress: { current: 0, total: 0 },

        // Track which image is selected in the gallery for detail view
        selectedImageId: null,
    };


    // ═══════════════════════════════════════════
    //  API Key — localStorage
    // ═══════════════════════════════════════════

    const STORAGE_KEY = "autobg_api_key";

    function getApiKey() {
        return localStorage.getItem(STORAGE_KEY) || "";
    }

    function setApiKey(key) {
        localStorage.setItem(STORAGE_KEY, key);
    }

    function removeApiKey() {
        localStorage.removeItem(STORAGE_KEY);
    }


    // ═══════════════════════════════════════════
    //  Toast Notifications
    // ═══════════════════════════════════════════

    function showToast(message, type = "info") {
        const container = $("#toast-container");

        const styles = {
            success: { icon: "✅", bg: "bg-emerald-900", text: "text-emerald-100" },
            error:   { icon: "❌", bg: "bg-red-900",     text: "text-red-100"     },
            info:    { icon: "ℹ️", bg: "bg-gray-900",    text: "text-gray-100"    },
            warning: { icon: "⚠️", bg: "bg-amber-900",   text: "text-amber-100"   },
        };
        const s = styles[type] || styles.info;

        const toast = document.createElement("div");
        toast.className = `${s.bg} ${s.text} px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-sm font-medium anim-fade-in max-w-sm`;
        toast.innerHTML = `<span>${s.icon}</span><span>${escapeHtml(message)}</span>`;

        container.appendChild(toast);

        setTimeout(() => {
            toast.classList.remove("anim-fade-in");
            toast.classList.add("anim-fade-out");
            toast.addEventListener("animationend", () => toast.remove());
        }, 4000);
    }


    // ═══════════════════════════════════════════
    //  Settings Modal
    // ═══════════════════════════════════════════

    function openSettings() {
        const modal = $("#settings-modal");
        modal.classList.remove("hidden");
        $("#api-key-input").value = getApiKey();
        setTimeout(() => $("#api-key-input").focus(), 100);
    }

    function closeSettings() {
        $("#settings-modal").classList.add("hidden");
    }

    function saveSettings() {
        const key = $("#api-key-input").value.trim();
        if (!key) {
            showToast("Please enter a valid API key.", "warning");
            return;
        }
        setApiKey(key);
        closeSettings();
        updateApiBanner();
        showToast("API key saved!", "success");
    }

    function clearKeyFromSettings() {
        removeApiKey();
        $("#api-key-input").value = "";
        updateApiBanner();
        showToast("API key cleared.", "info");
    }


    // ═══════════════════════════════════════════
    //  Help Popover
    // ═══════════════════════════════════════════

    function toggleHelp() {
        $("#help-popover").classList.toggle("hidden");
    }


    // ═══════════════════════════════════════════
    //  API Key Banner
    // ═══════════════════════════════════════════

    function updateApiBanner() {
        const banner = $("#api-banner");
        if (getApiKey()) {
            banner.classList.add("hidden");
        } else {
            banner.classList.remove("hidden");
        }
    }


    // ═══════════════════════════════════════════
    //  Navigation (SPA view switching)
    // ═══════════════════════════════════════════

    function switchView(view) {
        state.currentView = view;

        $$(".nav-btn").forEach((btn) => {
            if (btn.dataset.view === view) {
                btn.classList.add("bg-white", "text-gray-900", "shadow-sm");
                btn.classList.remove("text-gray-500", "hover:text-gray-700");
            } else {
                btn.classList.remove("bg-white", "text-gray-900", "shadow-sm");
                btn.classList.add("text-gray-500", "hover:text-gray-700");
            }
        });

        const dicutSection = $("#view-dicut");
        const addbgSection = $("#view-addbg");

        if (view === "dicut") {
            dicutSection.classList.remove("hidden");
            addbgSection.classList.add("hidden");
        } else {
            dicutSection.classList.add("hidden");
            addbgSection.classList.remove("hidden");
            renderAddBgGallery();
            renderAddBgResults();
        }
    }


    // ═══════════════════════════════════════════
    //  DICUT — File Handling
    // ═══════════════════════════════════════════

    function addFiles(fileList) {
        for (const file of fileList) {
            if (!file.type.startsWith("image/")) continue;

            const id = "f" + (++fileIdCounter);
            const url = URL.createObjectURL(file);

            state.files.push({
                id,
                file,
                name: file.name,
                size: file.size,
                originalUrl: url,
                resultBase64: null,
                status: "pending",
                error: null,
            });
        }
        renderDicutQueue();
    }

    function removeFile(id) {
        const idx = state.files.findIndex((f) => f.id === id);
        if (idx === -1) return;
        const entry = state.files[idx];
        if (entry.originalUrl) URL.revokeObjectURL(entry.originalUrl);
        state.files.splice(idx, 1);
        renderDicutQueue();
    }

    function clearAllFiles() {
        state.files.forEach((f) => {
            if (f.originalUrl) URL.revokeObjectURL(f.originalUrl);
        });
        state.files = [];
        renderDicutQueue();
    }


    // ═══════════════════════════════════════════
    //  DICUT — Processing
    // ═══════════════════════════════════════════

    async function processAllFiles() {
        const apiKey = getApiKey();
        if (!apiKey) {
            showToast("Please set your API key first.", "warning");
            openSettings();
            return;
        }

        const pending = state.files.filter((f) => f.status === "pending" || f.status === "error");
        if (!pending.length) {
            showToast("No files to process.", "info");
            return;
        }

        state.isProcessing = true;
        renderDicutControls();

        // Process files in parallel (max 3 concurrent)
        const concurrency = 3;
        const queue = [...pending];
        const workers = [];

        for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
            workers.push(processWorker(queue, apiKey));
        }
        await Promise.all(workers);

        state.isProcessing = false;
        renderDicutControls();

        const doneCount = state.files.filter((f) => f.status === "done").length;
        const errCount = state.files.filter((f) => f.status === "error").length;
        if (errCount > 0) {
            showToast(`Done! ${doneCount} succeeded, ${errCount} failed.`, "warning");
        } else {
            showToast(`All ${doneCount} images processed!`, "success");
        }
    }

    async function processWorker(queue, apiKey) {
        while (queue.length > 0) {
            const entry = queue.shift();
            await processFile(entry, apiKey);
        }
    }

    async function processFile(entry, apiKey) {
        entry.status = "processing";
        entry.error = null;
        renderFileCard(entry);

        const formData = new FormData();
        formData.append("file", entry.file);

        try {
            const res = await fetch("/api/dicut", {
                method: "POST",
                headers: { "X-Api-Key": apiKey },
                body: formData,
            });

            const data = await res.json();

            if (data.success) {
                entry.resultBase64 = data.image_base64;
                entry.status = "done";
            } else {
                entry.error = data.error || `HTTP ${res.status}`;
                entry.status = "error";
            }
        } catch (err) {
            entry.error = err.message;
            entry.status = "error";
        }

        renderFileCard(entry);
    }


    // ═══════════════════════════════════════════
    //  DICUT — Rendering
    // ═══════════════════════════════════════════

    function renderDicutQueue() {
        renderDicutControls();
        renderDicutCards();
    }

    function renderDicutControls() {
        const controls = $("#dicut-controls");
        if (state.files.length === 0) {
            controls.classList.add("hidden");
            return;
        }
        controls.classList.remove("hidden");

        const pending = state.files.filter((f) => f.status === "pending" || f.status === "error").length;
        const done = state.files.filter((f) => f.status === "done").length;

        $("#dicut-file-count").textContent = `${state.files.length} file${state.files.length !== 1 ? "s" : ""} · ${done} processed`;

        // Process button
        const btn = $("#btn-process-all");
        if (state.isProcessing) {
            btn.disabled = true;
            $("#process-btn-text").innerHTML = `
                <svg class="w-4 h-4 anim-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" stroke-linecap="round"/>
                </svg>
                Processing…`;
        } else {
            btn.disabled = pending === 0;
            $("#process-btn-text").textContent = pending > 0 ? `⚡ Process All (${pending})` : "⚡ All Done";
        }

        // "Send All to Add BG" button — visible only when there are completed results
        const sendAllBtn = $("#btn-send-all-addbg");
        if (done > 0 && !state.isProcessing) {
            sendAllBtn.classList.remove("hidden");
            sendAllBtn.classList.add("flex");
        } else {
            sendAllBtn.classList.add("hidden");
            sendAllBtn.classList.remove("flex");
        }
    }

    function renderDicutCards() {
        const container = $("#dicut-results");
        container.innerHTML = state.files.map(createFileCardHtml).join("");
    }

    /** Re-render a single card in-place (avoids full re-render flicker). */
    function renderFileCard(entry) {
        const existing = document.querySelector(`[data-file-id="${entry.id}"]`);
        if (existing) {
            existing.outerHTML = createFileCardHtml(entry);
        }
        renderDicutControls();
    }

    function createFileCardHtml(entry) {
        const statusBadge = {
            pending:    '<span class="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-medium">Pending</span>',
            processing: '<span class="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">Processing</span>',
            done:       '<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">Done</span>',
            error:      '<span class="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">Error</span>',
        }[entry.status];

        let resultContent;
        if (entry.status === "pending") {
            resultContent = `
                <div class="flex items-center justify-center h-48 text-gray-400 text-sm">
                    Ready to process
                </div>`;
        } else if (entry.status === "processing") {
            resultContent = `
                <div class="flex items-center justify-center h-48">
                    <svg class="w-8 h-8 text-blue-500 anim-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10" stroke-opacity="0.2"/>
                        <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
                    </svg>
                </div>`;
        } else if (entry.status === "done") {
            resultContent = `
                <div class="checkerboard rounded-lg overflow-hidden">
                    <img src="data:image/png;base64,${entry.resultBase64}" alt="Result"
                         class="w-full h-48 object-contain" loading="lazy">
                </div>`;
        } else {
            resultContent = `
                <div class="flex flex-col items-center justify-center h-48 text-red-500 text-sm text-center px-4">
                    <span class="text-lg mb-1">❌</span>
                    <span class="line-clamp-3">${escapeHtml(entry.error || "Unknown error")}</span>
                </div>`;
        }

        // Action buttons (visible only when done)
        const actions = entry.status === "done" ? `
            <div class="flex items-center gap-2 px-4 py-3 border-t border-gray-100">
                <button data-action="download" data-file-id="${entry.id}"
                    class="flex-1 text-sm px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium">
                    ⬇️ Download
                </button>
                <button data-action="send-addbg" data-file-id="${entry.id}"
                    class="flex-1 text-sm px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg transition-colors font-medium">
                    🪄 Send to Add BG
                </button>
            </div>` : "";

        return `
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden anim-fade-in" data-file-id="${entry.id}">
                <!-- Card Header -->
                <div class="flex items-center justify-between px-4 py-2.5 border-b border-gray-100">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="text-sm font-medium text-gray-700 truncate max-w-[200px]">${escapeHtml(entry.name)}</span>
                        <span class="text-xs text-gray-400 shrink-0">${formatFileSize(entry.size)}</span>
                    </div>
                    <div class="flex items-center gap-2">
                        ${statusBadge}
                        <button data-action="remove" data-file-id="${entry.id}"
                            class="w-7 h-7 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 flex items-center justify-center transition-colors text-lg leading-none"
                            title="Remove">×</button>
                    </div>
                </div>
                <!-- Image Pair -->
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-px bg-gray-100">
                    <div class="bg-white p-3">
                        <p class="text-xs text-gray-500 font-medium mb-2">Original</p>
                        <img src="${entry.originalUrl}" alt="Original"
                             class="w-full h-48 object-contain rounded-lg bg-gray-50" loading="lazy">
                    </div>
                    <div class="bg-white p-3">
                        <p class="text-xs text-gray-500 font-medium mb-2">Result</p>
                        ${resultContent}
                    </div>
                </div>
                ${actions}
            </div>`;
    }


    // ═══════════════════════════════════════════
    //  DICUT — Actions
    // ═══════════════════════════════════════════

    function downloadResult(id) {
        const entry = state.files.find((f) => f.id === id);
        if (!entry || !entry.resultBase64) return;

        const baseName = entry.name.replace(/\.[^.]+$/, "");
        downloadBase64(`data:image/png;base64,${entry.resultBase64}`, `${baseName}_nobg.png`);
    }

    /**
     * Send a single completed Dicut image to the Add BG processedImages gallery.
     */
    function sendToAddBg(id) {
        const entry = state.files.find((f) => f.id === id);
        if (!entry || !entry.resultBase64) return;

        // Avoid duplicates
        if (state.processedImages.some((p) => p.sourceFileId === entry.id)) {
            showToast("This image is already in the Add BG gallery.", "info");
            switchView("addbg");
            return;
        }

        const blob = base64ToBlob(entry.resultBase64, "image/png");
        const pId = "p" + (++fileIdCounter);

        state.processedImages.push({
            id: pId,
            sourceFileId: entry.id,
            name: entry.name,
            blob,
            url: URL.createObjectURL(blob),
            base64: entry.resultBase64,
            resultBase64: null,
            genStatus: "pending",
            genError: null,
        });

        switchView("addbg");
        showToast("Image sent to Add BG!", "success");
    }

    /**
     * Send ALL completed Dicut images to the Add BG gallery at once.
     */
    function sendAllToAddBg() {
        const doneFiles = state.files.filter((f) => f.status === "done" && f.resultBase64);
        if (doneFiles.length === 0) {
            showToast("No processed images to send.", "warning");
            return;
        }

        let addedCount = 0;
        for (const entry of doneFiles) {
            // Skip duplicates
            if (state.processedImages.some((p) => p.sourceFileId === entry.id)) continue;

            const blob = base64ToBlob(entry.resultBase64, "image/png");
            const pId = "p" + (++fileIdCounter);

            state.processedImages.push({
                id: pId,
                sourceFileId: entry.id,
                name: entry.name,
                blob,
                url: URL.createObjectURL(blob),
                base64: entry.resultBase64,
                resultBase64: null,
                genStatus: "pending",
                genError: null,
            });
            addedCount++;
        }

        if (addedCount === 0) {
            showToast("All images are already in the Add BG gallery.", "info");
        } else {
            showToast(`${addedCount} image${addedCount !== 1 ? "s" : ""} sent to Add BG!`, "success");
        }

        switchView("addbg");
    }


    // ═══════════════════════════════════════════
    //  ADD BG — Gallery Rendering
    // ═══════════════════════════════════════════

    function renderAddBgGallery() {
        const area = $("#addbg-gallery-area");

        if (state.processedImages.length === 0) {
            // Empty state — show upload zone
            area.innerHTML = `
                <div id="addbg-dropzone"
                    class="border-2 border-dashed border-gray-300 rounded-2xl bg-white p-8 sm:p-10 text-center
                           cursor-pointer hover:border-blue-400 hover:bg-blue-50/30 transition-all duration-200 group max-w-lg mx-auto">
                    <input type="file" id="addbg-file-input" class="hidden" multiple accept="image/png,image/webp">
                    <svg class="mx-auto h-8 w-8 text-gray-400 group-hover:text-blue-500 transition-colors mb-3" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                    </svg>
                    <p class="text-gray-600 font-medium text-sm">Upload transparent-background images</p>
                    <p class="text-xs text-gray-400 mt-1">PNG or WEBP · Or use <strong>Dicut</strong> first to remove backgrounds</p>
                </div>`;

            attachAddBgDropzoneHandlers();
            return;
        }

        // Thumbnail gallery + optional upload button
        const thumbsHtml = state.processedImages.map((img) => {
            const isSelected = img.id === state.selectedImageId;
            const ringClass = isSelected ? "ring-2 ring-blue-500 ring-offset-2" : "ring-1 ring-gray-200 hover:ring-blue-300";

            // Status indicator dot
            const statusDot = {
                pending:    '<span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-gray-400 border border-white"></span>',
                generating: '<span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-blue-500 border border-white anim-spin"></span>',
                done:       '<span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white"></span>',
                error:      '<span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-red-500 border border-white"></span>',
            }[img.genStatus];

            return `
                <button data-action="select-thumb" data-img-id="${img.id}"
                    class="relative rounded-lg overflow-hidden ${ringClass} transition-all duration-150 flex-shrink-0 group/thumb"
                    title="${escapeHtml(img.name)}">
                    <div class="w-20 h-20 checkerboard">
                        <img src="${img.url}" alt="${escapeHtml(img.name)}"
                             class="w-full h-full object-contain" loading="lazy">
                    </div>
                    ${statusDot}
                    <!-- Remove button -->
                    <span data-action="remove-gallery" data-img-id="${img.id}"
                        class="absolute top-0 left-0 w-5 h-5 bg-black/50 text-white text-xs flex items-center justify-center rounded-br-md
                               opacity-0 group-hover/thumb:opacity-100 transition-opacity cursor-pointer hover:bg-red-600">×</span>
                </button>`;
        }).join("");

        area.innerHTML = `
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden anim-fade-in">
                <div class="flex items-center justify-between px-4 py-2.5 border-b border-gray-100">
                    <div class="flex items-center gap-2">
                        <span class="text-sm font-medium text-gray-700">Image Gallery</span>
                        <span class="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">
                            ${state.processedImages.length} image${state.processedImages.length !== 1 ? "s" : ""}
                        </span>
                    </div>
                    <div class="flex items-center gap-2">
                        <button id="btn-add-more-images"
                            class="text-xs font-medium text-blue-600 hover:text-blue-700 transition-colors">
                            + Add more
                        </button>
                        <button id="btn-clear-gallery"
                            class="text-xs font-medium text-gray-500 hover:text-red-600 transition-colors">
                            Clear all
                        </button>
                    </div>
                </div>
                <!-- Thumbnail strip -->
                <div class="p-3 flex flex-wrap gap-2">
                    ${thumbsHtml}
                </div>
                <!-- Selected image detail (if any) -->
                <div id="gallery-detail"></div>
            </div>
            <!-- Hidden file input for "Add more" -->
            <input type="file" id="addbg-file-input-more" class="hidden" multiple accept="image/png,image/webp">`;

        // Render detail for selected image
        renderGalleryDetail();

        // Auto-select first image if none selected
        if (!state.selectedImageId && state.processedImages.length > 0) {
            state.selectedImageId = state.processedImages[0].id;
            renderGalleryDetail();
        }

        // Attach "Add more" handler
        const addMoreBtn = $("#btn-add-more-images");
        const moreInput = $("#addbg-file-input-more");
        if (addMoreBtn && moreInput) {
            addMoreBtn.addEventListener("click", () => moreInput.click());
            moreInput.addEventListener("change", (e) => {
                if (e.target.files.length > 0) {
                    handleAddBgFiles(e.target.files);
                    moreInput.value = "";
                }
            });
        }

        // Clear all handler
        const clearBtn = $("#btn-clear-gallery");
        if (clearBtn) {
            clearBtn.addEventListener("click", () => {
                state.processedImages.forEach((img) => {
                    if (img.url) URL.revokeObjectURL(img.url);
                });
                state.processedImages = [];
                state.selectedImageId = null;
                renderAddBgGallery();
                renderAddBgResults();
            });
        }
    }

    /** Render the detail view for the currently selected thumbnail. */
    function renderGalleryDetail() {
        const detailArea = $("#gallery-detail");
        if (!detailArea) return;

        const img = state.processedImages.find((p) => p.id === state.selectedImageId);
        if (!img) {
            detailArea.innerHTML = "";
            return;
        }

        const genBadge = {
            pending:    '<span class="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-medium">Pending</span>',
            generating: '<span class="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">Generating…</span>',
            done:       '<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">Done</span>',
            error:      '<span class="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">Error</span>',
        }[img.genStatus];

        // Build result column
        let resultCol = "";
        if (img.genStatus === "done" && img.resultBase64) {
            resultCol = `
                <div>
                    <p class="text-xs text-gray-500 font-medium mb-2">Generated</p>
                    <div class="rounded-lg overflow-hidden border border-gray-200">
                        <img src="data:image/png;base64,${img.resultBase64}" alt="Generated"
                             class="w-full h-48 object-contain bg-gray-50" loading="lazy">
                    </div>
                    <div class="flex gap-2 mt-2">
                        <button data-action="download-generated" data-img-id="${img.id}"
                            class="flex-1 text-xs px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium">
                            ⬇️ Download
                        </button>
                        <button data-action="regenerate-single" data-img-id="${img.id}"
                            class="flex-1 text-xs px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium">
                            🔄 Regenerate
                        </button>
                    </div>
                </div>`;
        } else if (img.genStatus === "generating") {
            resultCol = `
                <div>
                    <p class="text-xs text-gray-500 font-medium mb-2">Generated</p>
                    <div class="flex items-center justify-center h-48 bg-gray-50 rounded-lg border border-gray-200">
                        <svg class="w-8 h-8 text-blue-500 anim-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10" stroke-opacity="0.2"/>
                            <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
                        </svg>
                    </div>
                </div>`;
        } else if (img.genStatus === "error") {
            resultCol = `
                <div>
                    <p class="text-xs text-gray-500 font-medium mb-2">Generated</p>
                    <div class="flex flex-col items-center justify-center h-48 bg-red-50 rounded-lg border border-red-200 text-red-600 text-sm text-center px-4">
                        <span class="text-lg mb-1">❌</span>
                        <span class="line-clamp-3">${escapeHtml(img.genError || "Generation failed")}</span>
                    </div>
                </div>`;
        }

        detailArea.innerHTML = `
            <div class="px-3 pb-3 pt-1 border-t border-gray-100 anim-fade-in">
                <div class="flex items-center gap-2 mb-2 mt-2">
                    <span class="text-xs font-medium text-gray-700 truncate">${escapeHtml(img.name)}</span>
                    ${genBadge}
                </div>
                <div class="grid grid-cols-1 ${resultCol ? "sm:grid-cols-2" : ""} gap-3">
                    <div>
                        <p class="text-xs text-gray-500 font-medium mb-2">Input (transparent)</p>
                        <div class="checkerboard rounded-lg overflow-hidden">
                            <img src="${img.url}" alt="Input"
                                 class="w-full h-48 object-contain" loading="lazy">
                        </div>
                    </div>
                    ${resultCol}
                </div>
            </div>`;
    }


    // ═══════════════════════════════════════════
    //  ADD BG — File Handling (direct upload)
    // ═══════════════════════════════════════════

    function attachAddBgDropzoneHandlers() {
        const zone = $("#addbg-dropzone");
        const input = $("#addbg-file-input");

        if (!zone || !input) return;

        zone.addEventListener("click", () => input.click());

        input.addEventListener("change", (e) => {
            if (e.target.files.length > 0) {
                handleAddBgFiles(e.target.files);
                input.value = "";
            }
        });

        zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("dropzone-active"); });
        zone.addEventListener("dragleave", ()  => { zone.classList.remove("dropzone-active"); });
        zone.addEventListener("drop", (e) => {
            e.preventDefault();
            zone.classList.remove("dropzone-active");
            if (e.dataTransfer.files.length > 0) {
                handleAddBgFiles(e.dataTransfer.files);
            }
        });
    }

    /**
     * Handle files uploaded directly in the Add BG section.
     * Reads each file and adds it to processedImages.
     */
    function handleAddBgFiles(fileList) {
        let addedCount = 0;

        for (const file of fileList) {
            if (!file.type.startsWith("image/")) continue;

            const pId = "p" + (++fileIdCounter);
            const url = URL.createObjectURL(file);

            // We need to read as base64 for the blob field.
            // Use the raw File object as the blob (it implements Blob interface).
            state.processedImages.push({
                id: pId,
                sourceFileId: null,
                name: file.name,
                blob: file,
                url,
                base64: null, // will be set lazily if needed
                resultBase64: null,
                genStatus: "pending",
                genError: null,
            });
            addedCount++;
        }

        if (addedCount > 0) {
            showToast(`${addedCount} image${addedCount !== 1 ? "s" : ""} added!`, "success");
            // Select the first newly added image
            if (!state.selectedImageId) {
                state.selectedImageId = state.processedImages[0].id;
            }
            renderAddBgGallery();
        }
    }

    function removeGalleryImage(imgId) {
        const idx = state.processedImages.findIndex((p) => p.id === imgId);
        if (idx === -1) return;
        const img = state.processedImages[idx];
        if (img.url) URL.revokeObjectURL(img.url);
        state.processedImages.splice(idx, 1);

        // Update selection
        if (state.selectedImageId === imgId) {
            state.selectedImageId = state.processedImages.length > 0 ? state.processedImages[0].id : null;
        }

        renderAddBgGallery();
        renderAddBgResults();
    }


    // ═══════════════════════════════════════════
    //  ADD BG — Batch Generation
    // ═══════════════════════════════════════════

    /**
     * Generate backgrounds for ALL images in processedImages sequentially.
     * Uses the current text from the prompt textarea.
     */
    async function generateAllBackgrounds() {
        const apiKey = getApiKey();
        if (!apiKey) {
            showToast("Please set your API key first.", "warning");
            openSettings();
            return;
        }

        if (state.processedImages.length === 0) {
            showToast("No images in the gallery.", "warning");
            return;
        }

        const prompt = $("#prompt-textarea").value.trim();
        if (!prompt) {
            showToast("Please enter a background prompt.", "warning");
            $("#prompt-textarea").focus();
            return;
        }

        // Determine which images need generation (pending or error, not already done)
        const toGenerate = state.processedImages.filter(
            (img) => img.genStatus === "pending" || img.genStatus === "error"
        );

        if (toGenerate.length === 0) {
            showToast("All images already have generated backgrounds.", "info");
            return;
        }

        state.isBatchGenerating = true;
        state.batchProgress = { current: 0, total: toGenerate.length };
        updateGenerateAllButton();
        updateBatchProgress();

        // Process sequentially (Photoroom API — one at a time for reliability)
        for (const img of toGenerate) {
            img.genStatus = "generating";
            img.genError = null;

            // Select this image in the gallery so user can see progress
            state.selectedImageId = img.id;
            renderAddBgGallery();

            await generateSingleBackground(img, prompt, apiKey);

            state.batchProgress.current++;
            updateBatchProgress();
            renderAddBgGallery();
        }

        state.isBatchGenerating = false;
        updateGenerateAllButton();
        renderAddBgResults();

        const doneCount = state.processedImages.filter((p) => p.genStatus === "done").length;
        const errCount = state.processedImages.filter((p) => p.genStatus === "error").length;
        if (errCount > 0) {
            showToast(`Done! ${doneCount} succeeded, ${errCount} failed.`, "warning");
        } else {
            showToast(`All ${doneCount} backgrounds generated!`, "success");
        }
    }

    /**
     * Generate background for a single image entry.
     */
    async function generateSingleBackground(img, prompt, apiKey) {
        const formData = new FormData();
        formData.append("file", img.blob, img.name || "input.png");
        formData.append("prompt", prompt);

        try {
            const res = await fetch("/api/add-bg", {
                method: "POST",
                headers: { "X-Api-Key": apiKey },
                body: formData,
            });

            const data = await res.json();

            if (data.success) {
                img.resultBase64 = data.image_base64;
                img.genStatus = "done";
            } else {
                img.genError = data.error || `HTTP ${res.status}`;
                img.genStatus = "error";
            }
        } catch (err) {
            img.genError = err.message;
            img.genStatus = "error";
        }
    }

    /**
     * Regenerate background for a single image (called from the detail view).
     */
    async function regenerateSingle(imgId) {
        const apiKey = getApiKey();
        if (!apiKey) {
            showToast("Please set your API key first.", "warning");
            openSettings();
            return;
        }

        const img = state.processedImages.find((p) => p.id === imgId);
        if (!img) return;

        const prompt = $("#prompt-textarea").value.trim();
        if (!prompt) {
            showToast("Please enter a background prompt.", "warning");
            $("#prompt-textarea").focus();
            return;
        }

        img.genStatus = "generating";
        img.resultBase64 = null;
        img.genError = null;
        state.selectedImageId = imgId;
        renderAddBgGallery();

        await generateSingleBackground(img, prompt, apiKey);

        renderAddBgGallery();

        if (img.genStatus === "done") {
            showToast("Background regenerated!", "success");
        } else {
            showToast(img.genError || "Regeneration failed.", "error");
        }
    }


    // ═══════════════════════════════════════════
    //  ADD BG — UI Updates
    // ═══════════════════════════════════════════

    function updateGenerateAllButton() {
        const btn = $("#btn-generate-all");
        const text = $("#generate-all-btn-text");

        if (state.isBatchGenerating) {
            btn.disabled = true;
            text.innerHTML = `
                <svg class="w-4 h-4 anim-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <circle cx="12" cy="12" r="10" stroke-opacity="0.2"/>
                    <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
                </svg>
                Generating…`;
        } else {
            btn.disabled = false;
            const pendingCount = state.processedImages.filter(
                (p) => p.genStatus === "pending" || p.genStatus === "error"
            ).length;
            if (pendingCount > 0) {
                text.textContent = `🚀 Generate All (${pendingCount})`;
            } else if (state.processedImages.length > 0) {
                text.textContent = "🚀 All Done";
            } else {
                text.textContent = "🚀 Generate All";
            }
        }
    }

    function updateBatchProgress() {
        const container = $("#batch-progress");
        const label = $("#batch-progress-label");
        const count = $("#batch-progress-count");
        const bar = $("#batch-progress-bar");

        if (state.isBatchGenerating) {
            container.classList.remove("hidden");
            const { current, total } = state.batchProgress;
            label.textContent = `Generating backgrounds…`;
            count.textContent = `${current} / ${total}`;
            const pct = total > 0 ? Math.round((current / total) * 100) : 0;
            bar.style.width = `${pct}%`;
        } else {
            container.classList.add("hidden");
            bar.style.width = "0%";
        }
    }

    /**
     * Render the aggregate results area (summary of all generated images).
     */
    function renderAddBgResults() {
        const area = $("#addbg-results-area");
        const doneImages = state.processedImages.filter((p) => p.genStatus === "done" && p.resultBase64);

        if (doneImages.length === 0) {
            area.innerHTML = "";
            return;
        }

        const cardsHtml = doneImages.map((img) => `
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden anim-fade-in">
                <div class="grid grid-cols-2 gap-px bg-gray-100">
                    <div class="bg-white p-2">
                        <div class="checkerboard rounded-lg overflow-hidden">
                            <img src="${img.url}" alt="Input" class="w-full h-36 object-contain" loading="lazy">
                        </div>
                    </div>
                    <div class="bg-white p-2">
                        <div class="rounded-lg overflow-hidden border border-gray-100">
                            <img src="data:image/png;base64,${img.resultBase64}" alt="Generated"
                                 class="w-full h-36 object-contain bg-gray-50" loading="lazy">
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-2 px-3 py-2 border-t border-gray-100">
                    <span class="text-xs text-gray-500 truncate flex-1">${escapeHtml(img.name)}</span>
                    <button data-action="download-result-card" data-img-id="${img.id}"
                        class="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md transition-colors font-medium">
                        ⬇️
                    </button>
                </div>
            </div>`).join("");

        area.innerHTML = `
            <div class="anim-slide-up">
                <div class="flex items-center gap-3 mb-4">
                    <div class="flex-1 h-px bg-gray-200"></div>
                    <span class="text-sm font-semibold text-gray-900">✨ All Results (${doneImages.length})</span>
                    <div class="flex-1 h-px bg-gray-200"></div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    ${cardsHtml}
                </div>
            </div>`;
    }


    // ═══════════════════════════════════════════
    //  Prompt Management
    // ═══════════════════════════════════════════

    function resetPromptToDefault() {
        const textarea = $("#prompt-textarea");
        if (textarea) {
            textarea.value = DEFAULT_PROMPT;
            showToast("Prompt reset to default.", "info");
        }
    }


    // ═══════════════════════════════════════════
    //  Utilities
    // ═══════════════════════════════════════════

    function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
        return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    }

    function escapeHtml(str) {
        const div = document.createElement("div");
        div.textContent = str;
        return div.innerHTML;
    }

    function base64ToBlob(b64, mimeType) {
        mimeType = mimeType || "image/png";
        const byteString = atob(b64);
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
        }
        return new Blob([ab], { type: mimeType });
    }

    function downloadBase64(dataUrl, filename) {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }


    // ═══════════════════════════════════════════
    //  Initialization
    // ═══════════════════════════════════════════

    function init() {
        // ── API key banner ──
        updateApiBanner();

        // ── Navigation ──
        $$(".nav-btn").forEach((btn) => {
            btn.addEventListener("click", () => switchView(btn.dataset.view));
        });

        // ── Settings modal ──
        $("#btn-settings").addEventListener("click", openSettings);
        $("#btn-close-settings").addEventListener("click", closeSettings);
        $("#btn-save-key").addEventListener("click", saveSettings);
        $("#btn-clear-key").addEventListener("click", clearKeyFromSettings);

        $("#settings-modal").addEventListener("click", (e) => {
            if (e.target === e.currentTarget) closeSettings();
        });

        $("#api-key-input").addEventListener("keydown", (e) => {
            if (e.key === "Enter") saveSettings();
        });

        // ── Help popover ──
        $("#btn-help").addEventListener("click", (e) => {
            e.stopPropagation();
            toggleHelp();
        });
        document.addEventListener("click", () => {
            $("#help-popover").classList.add("hidden");
        });
        $("#help-popover").addEventListener("click", (e) => e.stopPropagation());

        // ── Dicut: Drop zone ──
        const dropzone = $("#dropzone");
        const fileInput = $("#file-input");

        dropzone.addEventListener("click", () => fileInput.click());

        fileInput.addEventListener("change", (e) => {
            if (e.target.files.length > 0) {
                addFiles(e.target.files);
                fileInput.value = "";
            }
        });

        dropzone.addEventListener("dragover", (e) => {
            e.preventDefault();
            dropzone.classList.add("dropzone-active");
        });
        dropzone.addEventListener("dragleave", () => {
            dropzone.classList.remove("dropzone-active");
        });
        dropzone.addEventListener("drop", (e) => {
            e.preventDefault();
            dropzone.classList.remove("dropzone-active");
            if (e.dataTransfer.files.length > 0) {
                addFiles(e.dataTransfer.files);
            }
        });

        document.addEventListener("dragover", (e) => e.preventDefault());
        document.addEventListener("drop", (e) => e.preventDefault());

        // ── Dicut: Controls ──
        $("#btn-process-all").addEventListener("click", processAllFiles);
        $("#btn-clear-all").addEventListener("click", clearAllFiles);
        $("#btn-send-all-addbg").addEventListener("click", sendAllToAddBg);

        // ── Dicut: Event delegation on results container ──
        $("#dicut-results").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-action]");
            if (!btn) return;

            const action = btn.dataset.action;
            const fileId = btn.dataset.fileId;

            switch (action) {
                case "download":    downloadResult(fileId); break;
                case "send-addbg":  sendToAddBg(fileId);    break;
                case "remove":      removeFile(fileId);     break;
            }
        });

        // ── Add BG: Prompt textarea — pre-fill with default ──
        const textarea = $("#prompt-textarea");
        textarea.value = DEFAULT_PROMPT;

        // ── Add BG: Reset prompt button ──
        $("#btn-reset-prompt").addEventListener("click", resetPromptToDefault);

        // ── Add BG: Generate All button ──
        $("#btn-generate-all").addEventListener("click", generateAllBackgrounds);

        // ── Add BG: Event delegation on gallery area ──
        $("#addbg-gallery-area").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-action]");
            if (!btn) return;

            const action = btn.dataset.action;
            const imgId = btn.dataset.imgId;

            switch (action) {
                case "select-thumb":
                    state.selectedImageId = imgId;
                    renderAddBgGallery();
                    break;
                case "remove-gallery":
                    e.stopPropagation(); // prevent select-thumb from firing
                    removeGalleryImage(imgId);
                    break;
                case "download-generated": {
                    const img = state.processedImages.find((p) => p.id === imgId);
                    if (img && img.resultBase64) {
                        const baseName = img.name.replace(/\.[^.]+$/, "");
                        downloadBase64(`data:image/png;base64,${img.resultBase64}`, `${baseName}_bg.png`);
                    }
                    break;
                }
                case "regenerate-single":
                    regenerateSingle(imgId);
                    break;
            }
        });

        // ── Add BG: Event delegation on results area ──
        $("#addbg-results-area").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-action]");
            if (!btn) return;

            if (btn.dataset.action === "download-result-card") {
                const imgId = btn.dataset.imgId;
                const img = state.processedImages.find((p) => p.id === imgId);
                if (img && img.resultBase64) {
                    const baseName = img.name.replace(/\.[^.]+$/, "");
                    downloadBase64(`data:image/png;base64,${img.resultBase64}`, `${baseName}_bg.png`);
                }
            }
        });

        // ── Initial renders ──
        renderAddBgGallery();
        updateGenerateAllButton();
    }

    // ── Boot ──
    document.addEventListener("DOMContentLoaded", init);

    // Expose openSettings globally for the API banner button
    window.__app = { openSettings };

})();
