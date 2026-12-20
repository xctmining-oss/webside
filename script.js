const form = document.querySelector(".quote-form");
const whatsappLink = document.querySelector("#whatsapp-rfq");
const copyButton = document.querySelector("#copy-rfq");
const formStatus = document.querySelector("#form-status");
const partSearch = document.querySelector("#part-search");
const finderResults = Array.from(document.querySelectorAll(".finder-result"));
const inquiryLink = document.querySelector("#inquire-search");

// Keep the 3D demos usable when the site is opened directly from disk.
if (location.protocol === "file:") {
  for (const link of document.querySelectorAll('a[href$="-coupling-showcase"]')) {
    link.setAttribute("href", link.getAttribute("href") + ".html");
  }
}

const menuButton = document.querySelector(".menu-toggle");
if (menuButton) {
  const nav = document.getElementById(menuButton.getAttribute("aria-controls"));
  const menus = document.querySelectorAll(".nav-menu");
  const isOpen = () => menuButton.getAttribute("aria-expanded") === "true";
  function setNav(open) {
    menuButton.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
    if (open) nav.querySelector("summary").focus({ preventScroll: true });
    else menus.forEach(menu => menu.open = false);
  }
  menuButton.hidden = false;
  menuButton.addEventListener("click", () => setNav(!isOpen()));
  nav.addEventListener("focusout", event => {
    if (isOpen() && event.relatedTarget && event.relatedTarget !== menuButton &&
        !nav.contains(event.relatedTarget)) setNav(false);
  });
  document.addEventListener("click", event => {
    for (const menu of menus) {
      if (!menu.contains(event.target) || event.target.closest("a")) menu.open = false;
    }
    if (isOpen() && !menuButton.contains(event.target) &&
        (!nav.contains(event.target) || event.target.closest("a"))) setNav(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const menu = document.querySelector(".nav-menu[open]");
    if (menu) {
      menu.open = false;
      menu.querySelector("summary").focus();
    } else if (isOpen()) {
      setNav(false);
      menuButton.focus();
    }
  });
  for (const menu of menus) {
    menu.addEventListener("focusout", event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    });
  }
}

const slideActions = document.querySelector(".slide-actions");
if (slideActions) {
  const exhibits = document.querySelectorAll(".exhibit");
  let current = 0;
  function changeSlide(step) {
    exhibits[current].hidden = true;
    current = (current + step + exhibits.length) % exhibits.length;
    exhibits[current].hidden = false;
  }
  slideActions.hidden = false;
  slideActions.querySelector(".back").addEventListener("click", () => changeSlide(-1));
  slideActions.querySelector(".next").addEventListener("click", () => changeSlide(1));
}

const viewSwitch = document.querySelector(".view-switch");
if (viewSwitch) {
  const catalog = document.querySelector("#product-index");
  const buttons = viewSwitch.querySelectorAll("button");
  function chooseView(index) {
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(index === i)));
    catalog.classList.toggle("photo-view", index === 0);
  }
  buttons.forEach((button, i) => button.addEventListener("click", () => chooseView(i)));
  viewSwitch.hidden = false;
  chooseView(0);
}

function getRfqEndpoint() {
  if (!form) return "";
  const endpoint = (window.XCT_RFQ_ENDPOINT || form.dataset.rfqEndpoint || "").trim();
  if (!endpoint || endpoint.includes("YOUR_PROJECT_REF")) return "";
  return endpoint;
}

function buildRfqText(data) {
  return (
    `Customer name: ${data.get("Customer name") || ""}\n` +
    `Customer contact: ${data.get("Customer contact") || ""}\n` +
    `Crusher model: ${data.get("Crusher model") || ""}\n` +
    `Part required: ${data.get("Part required") || ""}\n` +
    `Quantity: ${data.get("Quantity") || ""}\n` +
    `Destination country: ${data.get("Destination country") || ""}\n\n` +
    `${data.get("Message") || ""}`
  );
}

function updateRfqLinks() {
  if (!form) return "";
  const data = new FormData(form);
  const subject = encodeURIComponent(["RFQ", data.get("Crusher model"), data.get("Part required") || "Crusher Parts"].filter(Boolean).join(" - "));
  const bodyText = buildRfqText(data);
  const body = encodeURIComponent(bodyText);

  form.action = `mailto:leon@xctmining.com?subject=${subject}&body=${body}`;
  if (whatsappLink) {
    whatsappLink.href = `https://wa.me/8613013110975?text=${body}`;
  }
  return bodyText;
}

if (form) {
  // Only accept model codes linked from our catalog. Keep restored form values.
  const model = new URLSearchParams(location.search).get("model");
  if (["HP300", "HP500", "CH440", "C125"].includes(model)) {
    form.elements.namedItem("Crusher model").value ||= model;
    if (location.hash === "#quote") {
      for (const link of document.querySelectorAll(".language-switcher a")) {
        const url = new URL(link.href);
        url.searchParams.set("model", model);
        url.hash = "quote";
        link.href = url.href;
      }
    }
  }
  form.addEventListener("input", updateRfqLinks);
  form.addEventListener("submit", async (event) => {
    updateRfqLinks();
    const endpoint = getRfqEndpoint();
    if (!endpoint) {
      event.preventDefault();
      window.location.href = form.action;
      return;
    }

    event.preventDefault();
    const data = new FormData(form);
    if (formStatus) formStatus.textContent = "Sending RFQ...";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: data.get("Customer name") || "",
          customerContact: data.get("Customer contact") || "",
          crusherModel: data.get("Crusher model") || "",
          partRequired: data.get("Part required") || "",
          quantity: data.get("Quantity") || "",
          destinationCountry: data.get("Destination country") || "",
          message: data.get("Message") || "",
          website: data.get("Website") || "",
          sourcePage: window.location.href,
          pageLanguage: document.documentElement.lang || "en",
        }),
      });

      if (!response.ok) throw new Error("RFQ request failed");

      form.reset();
      updateRfqLinks();
      if (formStatus) formStatus.textContent = "Thank you. Your RFQ has been sent to XCT Mining.";
    } catch {
      updateRfqLinks();
      if (formStatus) formStatus.textContent = "Online submission failed. Opening Email RFQ fallback.";
      window.location.href = form.action;
    }
  });
  updateRfqLinks();
}

if (copyButton) {
  copyButton.addEventListener("click", async () => {
    const text = updateRfqLinks();
    try {
      await navigator.clipboard.writeText(text);
      if (formStatus) formStatus.textContent = "RFQ text copied. Paste it into email, WhatsApp or your procurement system.";
    } catch {
      if (formStatus) formStatus.textContent = "Copy failed. Please select the form text manually or use Email RFQ.";
    }
  });
}

function normalizeSearch(value) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_/]+/g, " ").replace(/\bh\s+(?=4800\b)/g, "h")
    .replace(/\b(hp|gp|ch|cs|c|mn)\s+(?=\d)/g, "$1").trim();
}

if (partSearch && inquiryLink && form) {
  partSearch.closest(".finder-tools").hidden = false;
  const finder = document.getElementById("models");
  const panel = document.getElementById("finder-panel");
  const showResults = finder.querySelector(".find-button");
  const closeResults = finder.querySelector(".close-results");
  function showPanel(visible) {
    panel.hidden = !visible;
    showResults.setAttribute("aria-expanded", String(visible));
  }
  function openFinder() {
    showPanel(true);
    partSearch.focus({ preventScroll: true });
    finder.scrollIntoView({ block: "start" });
  }
  function collapseFinder() {
    showPanel(false);
    partSearch.focus({ preventScroll: true });
  }
  closeResults.hidden = false;
  showPanel(Boolean(partSearch.value.trim()) || location.hash === "#models");
  document.querySelectorAll('a[href="#models"]').forEach(link => link.addEventListener("click", openFinder));
  showResults.addEventListener("click", openFinder);
  closeResults.addEventListener("click", collapseFinder);
  partSearch.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter") openFinder();
    if (event.key === "Escape" && !partSearch.value) collapseFinder();
  });
  const status = document.querySelector("#finder-status");
  const groups = document.querySelectorAll(".finder-group");
  // Product synonyms are shared by model, series and product links in all languages.
  const synonyms = {
    liners: "cone crushers mantle bowl liner concave manganese Mn13Cr2 Mn18Cr2 Mn22Cr2 衬板 圆锥破 动锥 定锥 高锰钢 破碎壁 轧臼壁 броня конус дробилки бронеконус футеровка подвижный неподвижный manto tazon concavo revestimiento acero manganeso trituradora chancadora mantles liners concaves revestimientos",
    bushings: "bronze copper eccentric bushings socket liner shaft sleeve frame countershaft 铜套 偏心铜套 偏心套 主轴衬套 铜件 球面瓦 втулка эксцентрика бронзовая втулки подпятник casquillo buje excentrico bronce eccentric bushing bushings 偏心衬套 偏心轴套 bujes втулки",
    hardware: "lock nut mantle nut torch ring feed cone 锁紧螺母 切割环 给料锥 стопорная гайка кольцо tuerca de bloqueo anillo de corte nuts rings tuercas anillos",
    counterweights: "eccentric counterweights cast steel 偏心配重 铸钢件 противовес contrapeso",
    couplings: "hydraulic safety couplings protection 液压安全联轴器 гидравлическая муфта acoplamiento hidraulico seguridad",
    jaw: "jaw crusher fixed movable jaw plates cheek plates wedges side liner tooth profile manganese Mn13Cr2 Mn18Cr2 Mn22Cr2 颚式破碎机 颚板 齿板 护板 楔块 щековые плиты плита щеки клин боковая футеровка placa mandibula fija movil lateral cuña",
    vsi: "Barmac VSI rotor tips distributor plate grizzly bar 转子 抛料头 筛条 ротор ротора колосник rotor punta parrilla",
  };
  const entries = finderResults.map(link => {
    const terms = link.dataset.families.split(" ").map(key => synonyms[key] || key);
    const label = [...link.children].map(child => child.textContent).join(" ");
    return { link, text: normalizeSearch([label, ...terms].join(" ")) };
  });
  function filterParts() {
    const query = normalizeSearch(partSearch.value);
    const terms = query.split(/\s+/);
    let count = 0;
    for (const { link, text } of entries) {
      const match = terms.every(term => text.includes(term));
      link.classList.toggle("is-hidden", !match);
      if (match) count++;
    }
    groups.forEach(group => {
      group.hidden = !group.querySelector(".finder-result:not(.is-hidden)");
    });
    status.textContent = !query ? "" : count ? status.dataset.matches.replace("{n}", count) : status.dataset.empty;
    inquiryLink.hidden = !partSearch.value.trim();
  }
  partSearch.addEventListener("input", () => {
    if (panel.hidden) finder.scrollIntoView({ block: "start" });
    showPanel(true);
    filterParts();
  });
  filterParts();

  inquiryLink.addEventListener("click", () => {
    const query = partSearch.value.trim();
    const match = query.match(/\b(?:(?:HP|CH|CS|GP|C)[ -]?\d{3}|H[ -]?4800)\b/i);
    const modelField = form.elements.namedItem("Crusher model");
    const partField = form.elements.namedItem("Part required");
    const message = form.elements.namedItem("Message");
    const model = match ? match[0].toUpperCase().replace(/[ -]/g, "") : "";
    const part = model ? query.replace(match[0], "").trim() : query;
    if ((model && modelField.value && modelField.value !== model) ||
        (part && partField.value && partField.value !== part)) {
      if (!message.value.split("\n").includes(query)) {
        message.value = [message.value, query].filter(Boolean).join("\n");
      }
    } else {
      modelField.value ||= model;
      partField.value ||= part;
    }
    updateRfqLinks();
  });
}
