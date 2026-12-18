(function () {
  "use strict";

  var STATUSES = [
    ["new", "Новая"],
    ["in_progress", "В работе"],
    ["contacted", "Связались"],
    ["archived", "Архив"]
  ];

  var DEVICES = {
    mobile: "Телефон",
    tablet: "Планшет",
    desktop: "Компьютер",
    unknown: "Неизвестно"
  };

  var loginPage = document.getElementById("login-page");
  var loginForm = document.getElementById("login-form");
  var loginError = document.getElementById("login-error");
  var appNode = document.getElementById("app");
  var credentials = "";
  var listNode = document.getElementById("list");
  var detailNode = document.getElementById("detail");
  var summaryNode = document.getElementById("summary");
  var errorNode = document.getElementById("crm-error");
  var leads = [];
  var selectedId = "";

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function showError(message) {
    errorNode.hidden = !message;
    errorNode.textContent = message || "";
  }

  function statusLabel(code) {
    for (var i = 0; i < STATUSES.length; i += 1) {
      if (STATUSES[i][0] === code) return STATUSES[i][1];
    }
    return code || "";
  }

  function formatWhen(value) {
    if (!value) return "";
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });
  }

  function addFact(title, value) {
    if (!value) return;
    document.getElementById("facts").appendChild(el("dt", "", title));
    document.getElementById("facts").appendChild(el("dd", "", value));
  }

  function utmText(metrics) {
    var parts = [];
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (key) {
      if (metrics[key]) parts.push(key.replace("utm_", "") + ": " + metrics[key]);
    });
    return parts.join(", ");
  }

  function screenText(metrics) {
    if (!metrics.screen_width && !metrics.screen_height) return "";
    return (metrics.screen_width || "?") + " × " + (metrics.screen_height || "?");
  }

  function renderDetail(lead) {
    if (!lead) {
      detailNode.hidden = true;
      return;
    }
    detailNode.hidden = false;
    document.getElementById("detail-name").textContent = lead.name;
    var facts = document.getElementById("facts");
    facts.replaceChildren();
    addFact("Когда", formatWhen(lead.created_at));
    addFact("Статус", statusLabel(lead.status));
    addFact("Телефон", lead.phone);
    addFact("Почта", lead.email);
    addFact("Компания", lead.company);
    addFact("Бюджет", lead.budget);
    addFact("Связь", lead.contact_method);
    addFact("Задача", lead.business_info);
    addFact("Комментарий", lead.comment);

    var metrics = lead.metrics || {};
    var server = (lead.analysis && lead.analysis.server) || {};
    addFact("Устройство", DEVICES[server.device] || "");
    addFact("Откуда пришёл", metrics.referrer);
    addFact("Страница", metrics.page_url);
    addFact("UTM", utmText(metrics));
    addFact("Язык", metrics.language);
    addFact("Часовой пояс", metrics.timezone);
    addFact("Экран", screenText(metrics));
    addFact("IP", lead.client_ip);
  }

  function renderList() {
    listNode.replaceChildren();
    summaryNode.textContent = leads.length ? "Всего " + leads.length : "Пока нет заявок.";
    leads.forEach(function (lead) {
      var card = el("article", "card");
      var open = el("button", "row", "");
      open.type = "button";
      if (lead.id === selectedId) open.setAttribute("aria-current", "true");
      open.appendChild(el("strong", "", lead.name));
      open.appendChild(el("span", "meta", [formatWhen(lead.created_at), lead.company, lead.budget].filter(Boolean).join(" · ")));
      open.addEventListener("click", function () {
        selectedId = lead.id;
        renderList();
        renderDetail(lead);
      });

      var label = el("label", "status-label", "Статус");
      var select = document.createElement("select");
      select.setAttribute("aria-label", "Статус заявки " + lead.name);
      STATUSES.forEach(function (item) {
        var option = el("option", "", item[1]);
        option.value = item[0];
        if (item[0] === lead.status) option.selected = true;
        select.appendChild(option);
      });
      select.addEventListener("change", function () {
        saveStatus(lead, select);
      });
      label.appendChild(select);

      card.appendChild(open);
      card.appendChild(label);
      listNode.appendChild(card);
    });
  }

  function saveStatus(lead, select) {
    var previous = lead.status;
    select.disabled = true;
    fetch("/api/crm/leads/" + lead.id, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: credentials
      },
      body: JSON.stringify({ status: select.value })
    })
      .then(function (response) {
        if (response.status === 401) throw new Error("Нужно войти заново.");
        if (!response.ok) throw new Error("Не удалось обновить статус.");
        return response.json();
      })
      .then(function (updated) {
        lead.status = updated.status;
        if (selectedId === lead.id) renderDetail(lead);
      })
      .catch(function (error) {
        select.value = previous;
        showError(error.message || "Не удалось обновить статус.");
      })
      .finally(function () {
        select.disabled = false;
      });
  }

  function load() {
    showError("");
    fetch("/api/crm/leads", { headers: { Accept: "application/json", Authorization: credentials } })
      .then(function (response) {
        if (response.status === 401) throw new Error("Нужно войти заново.");
        if (!response.ok) throw new Error("Не удалось загрузить заявки.");
        return response.json();
      })
      .then(function (rows) {
        loginPage.hidden = true;
        appNode.hidden = false;
        leads = rows;
        if (!selectedId && leads.length) selectedId = leads[0].id;
        var selected = leads.filter(function (lead) { return lead.id === selectedId; })[0] || null;
        if (!selected) selectedId = "";
        renderList();
        renderDetail(selected);
      })
      .catch(function (error) {
        if (!appNode.hidden) {
          summaryNode.textContent = "";
          showError(error.message || "Не удалось загрузить заявки.");
          return;
        }
        loginError.hidden = false;
        loginError.textContent = error.message === "Нужно войти заново."
          ? "Неверный логин или пароль."
          : (error.message || "Не удалось войти.");
      });
  }

  loginForm.addEventListener("submit", function (event) {
    event.preventDefault();
    loginError.hidden = true;
    var user = document.getElementById("user").value;
    var password = document.getElementById("password").value;
    credentials = "Basic " + btoa(user + ":" + password);
    load();
  });
})();
