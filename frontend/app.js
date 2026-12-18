(function () {
  "use strict";

  var form = document.getElementById("lead-form");
  var success = document.getElementById("success");
  var submitButton = document.getElementById("submit");
  var formError = document.getElementById("form-error");
  var fields = ["name", "phone", "email", "company", "business_info", "budget", "contact_method", "comment"];

  function textValue(id) {
    var node = document.getElementById(id);
    return node ? node.value.trim() : "";
  }

  function blankToNull(value) {
    return value ? value : null;
  }

  function clip(value, limit) {
    return String(value || "").slice(0, limit);
  }

  function queryParam(name) {
    return clip(new URLSearchParams(window.location.search).get(name) || "", 200);
  }

  function deviceFromWidth(width) {
    if (!width) return "unknown";
    if (width < 768) return "mobile";
    if (width < 1024) return "tablet";
    return "desktop";
  }

  function metrics() {
    var width = window.screen ? window.screen.width : null;
    var height = window.screen ? window.screen.height : null;
    var utmSource = queryParam("utm_source");
    var utmMedium = queryParam("utm_medium");
    var utmCampaign = queryParam("utm_campaign");
    var utmTerm = queryParam("utm_term");
    var utmContent = queryParam("utm_content");
    var timezone = "";
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (error) {
      timezone = "";
    }
    return {
      user_agent: clip(navigator.userAgent, 500),
      referrer: clip(document.referrer, 1000),
      language: clip(navigator.language, 40),
      screen_width: width,
      screen_height: height,
      timezone: clip(timezone, 80),
      page_url: clip(window.location.href, 1000),
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      utm_term: utmTerm,
      utm_content: utmContent
    };
  }

  function analysis(data, technical) {
    var channels = (data.phone ? 1 : 0) + (data.email ? 1 : 0);
    return {
      device: deviceFromWidth(technical.screen_width),
      has_utm: Boolean(
        technical.utm_source ||
        technical.utm_medium ||
        technical.utm_campaign ||
        technical.utm_term ||
        technical.utm_content
      ),
      contact_channels: channels,
      local_hour: new Date().getHours()
    };
  }

  function clearErrors() {
    formError.hidden = true;
    formError.textContent = "";
    form.querySelectorAll("[aria-invalid]").forEach(function (input) {
      input.removeAttribute("aria-invalid");
    });
    form.querySelectorAll(".has-error").forEach(function (holder) {
      holder.classList.remove("has-error");
    });
    fields.forEach(function (name) {
      var node = document.getElementById(name + "-error");
      if (node) {
        node.hidden = true;
        node.textContent = "";
      }
    });
  }

  function showErrors(map) {
    var names = Object.keys(map || {});
    if (!names.length) {
      formError.hidden = false;
      formError.textContent = "Проверьте поля и отправьте заявку ещё раз.";
      return;
    }
    names.forEach(function (name) {
      if (name === "form") {
        formError.hidden = false;
        formError.textContent = map[name];
        return;
      }
      var node = document.getElementById(name + "-error");
      var input = document.getElementById(name) || form.querySelector("[name='" + name + "']");
      if (!node) {
        formError.hidden = false;
        formError.textContent = map[name];
        return;
      }
      node.hidden = false;
      node.textContent = map[name];
      if (input) {
        input.setAttribute("aria-invalid", "true");
        var holder = input.closest(".field");
        if (holder) holder.classList.add("has-error");
      }
    });
    var first = form.querySelector("[aria-invalid='true']");
    if (first && first.focus) first.focus();
  }

  function payload() {
    var data = {
      name: textValue("name"),
      phone: blankToNull(textValue("phone")),
      email: blankToNull(textValue("email")),
      company: blankToNull(textValue("company")),
      business_info: textValue("business_info"),
      budget: document.getElementById("budget").value,
      contact_method: (form.querySelector("input[name='contact_method']:checked") || {}).value || "",
      comment: blankToNull(textValue("comment"))
    };
    var technical = metrics();
    data.metrics = technical;
    data.analysis = analysis(data, technical);
    return data;
  }

  function localProblems(data) {
    var problems = {};
    if (data.name.trim().length < 2) problems.name = "Укажите имя";
    if (!data.phone && !data.email) {
      problems.phone = "Укажите телефон или электронную почту";
      problems.email = "Укажите телефон или электронную почту";
    }
    if (data.business_info.trim().length < 10) {
      problems.business_info = "Опишите бизнес и задачу хотя бы в нескольких словах";
    }
    if (!data.budget) problems.budget = "Выберите бюджет из списка";
    if (!data.contact_method) problems.contact_method = "Выберите способ связи";
    return problems;
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    clearErrors();
    var data = payload();
    var problems = localProblems(data);
    if (Object.keys(problems).length) {
      showErrors(problems);
      return;
    }

    submitButton.disabled = true;
    fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(data)
    })
      .then(function (response) {
        return response.json().then(function (body) {
          return { ok: response.ok, status: response.status, body: body };
        });
      })
      .then(function (result) {
        if (result.ok) {
          form.hidden = true;
          success.hidden = false;
          document.getElementById("another").focus();
          return;
        }
        if (result.status === 429) {
          formError.hidden = false;
          formError.textContent = "Слишком много попыток. Подождите минуту.";
          return;
        }
        showErrors((result.body && result.body.fields) || { form: (result.body && result.body.detail) || "Не удалось сохранить заявку" });
      })
      .catch(function () {
        formError.hidden = false;
        formError.textContent = "Не удалось отправить заявку. Попробуйте ещё раз.";
      })
      .finally(function () {
        submitButton.disabled = false;
      });
  });

  document.getElementById("another").addEventListener("click", function () {
    form.reset();
    clearErrors();
    success.hidden = true;
    form.hidden = false;
    document.getElementById("name").focus();
  });
})();
