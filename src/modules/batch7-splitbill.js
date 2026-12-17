/* ToolsForAll batch 7: Split Bill Friend (slug: split-bill-friend, Calculators).
   Group-trip settlement: add friends, record who paid for what and who shares
   each expense, then get the fewest payments that settle everyone up.
   Everything runs locally in the browser; nothing is uploaded.

   Pure logic is exposed for tests as window.TFASplitBill:
     compute(friends, expenses)
       friends:  ["Friend A", ...] or [{ id, name }, ...]   (minimum 2)
       expenses: [{ title, amountPaise, payerId, sharerIds }, ...]
                 - amountPaise is a whole number of paise (₹1 = 100 paise).
                   amountRupees is also accepted; a bare `amount` is paise.
                 - payerId / sharerIds may be friend ids or names
                   (paidBy/payer and sharedBy/sharers/splitAmong also work;
                   omitted sharers means everyone shares).
       returns { totalPaise, rows: [{ id, name, paidPaise, sharePaise,
                 balancePaise }], balances: { id: balancePaise }, payments }
                 balance = paid - share (positive = gets money back).
                 Each expense is split equally in whole paise; leftover
                 paise go one each to the first selected sharers.
     settle(balances)
       balances: rows array as above, or { nameOrId: balancePaise }.
                 Must add up to zero.
       returns [{ from, to, fromId, toId, amountPaise, text }] by repeatedly
                 matching the biggest ower with the biggest receiver for the
                 smaller of the two balances, until everyone is at zero.
   All money is whole paise internally; rupees only appear when formatting. */
(function () {
  "use strict";
  var rootObj = typeof window !== "undefined" ? window : globalThis;

  /* ---------------- pure logic ---------------- */

  function trimStr(s) { return String(s == null ? "" : s).trim(); }

  /* ₹ formatting from paise: Indian grouping, 2 decimals only when paise. */
  function formatPaise(paise) {
    var p = Math.round(Number(paise) || 0);
    var sign = p < 0 ? "−" : "";
    var abs = Math.abs(p);
    var rupees = abs / 100;
    var digits = abs % 100 === 0 ? 0 : 2;
    return sign + "₹" + rupees.toLocaleString("en-IN", {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    });
  }

  /* Parse a typed ₹ amount ("1,200.50") into whole paise, or throw. */
  function parseAmountToPaise(text) {
    var s = trimStr(text).replace(/,/g, "").replace(/^₹\s*/, "");
    if (!s) throw new Error("Enter an amount in ₹.");
    if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(s)) {
      throw new Error("Enter a valid amount in ₹, like 450 or 1,200.50 (at most 2 decimal places for paise).");
    }
    var parts = s.split(".");
    var paise = parseInt(parts[0] || "0", 10) * 100 +
      (parts[1] ? parseInt((parts[1] + "0").slice(0, 2), 10) : 0);
    if (!isFinite(paise) || paise <= 0) throw new Error("Amount must be more than ₹0.");
    if (!Number.isSafeInteger(paise)) throw new Error("That amount is too large.");
    return paise;
  }

  function normFriends(friends) {
    if (!Array.isArray(friends) || friends.length < 2) {
      throw new Error("Add at least 2 friends to split a bill.");
    }
    var seenName = {}, seenId = {}, list = [];
    friends.forEach(function (f) {
      var name = trimStr(typeof f === "string" ? f : (f && (f.name != null ? f.name : f.id)));
      var id = (f && typeof f === "object" && f.id != null) ? String(f.id) : name;
      if (!name) throw new Error("Every friend needs a name — one name is empty.");
      if (seenName[name.toLowerCase()]) {
        throw new Error("\"" + name + "\" is already in the friends list. Names must be different.");
      }
      if (seenId[id]) throw new Error("Duplicate friend id \"" + id + "\".");
      seenName[name.toLowerCase()] = 1;
      seenId[id] = 1;
      list.push({ id: id, name: name });
    });
    return list;
  }

  function friendIndex(list) {
    var byId = {}, byName = {};
    list.forEach(function (f) { byId[f.id] = f; byName[f.name.toLowerCase()] = f; });
    return { byId: byId, byName: byName };
  }

  function resolveFriend(ref, idx, what) {
    if (ref == null || trimStr(ref && typeof ref === "object" ? (ref.id != null ? ref.id : ref.name) : ref) === "") {
      throw new Error(what + " is required.");
    }
    var key = (ref && typeof ref === "object") ? (ref.id != null ? ref.id : ref.name) : ref;
    var found = idx.byId[String(key)] || idx.byName[trimStr(key).toLowerCase()];
    if (!found) throw new Error(what + " \"" + trimStr(key) + "\" is not in the friends list.");
    return found;
  }

  function firstDefined(obj, keys) {
    for (var i = 0; i < keys.length; i++) if (obj[keys[i]] !== undefined) return obj[keys[i]];
    return undefined;
  }

  function normExpense(e, list, idx) {
    if (!e || typeof e !== "object") throw new Error("Each expense needs a title, amount, payer and sharers.");
    var title = trimStr(e.title) || "Expense";
    var raw = firstDefined(e, ["amountPaise", "amount"]);
    if (raw === undefined && e.amountRupees !== undefined) raw = Number(e.amountRupees) * 100;
    if (raw === undefined || raw === null || raw === "" || !isFinite(Number(raw))) {
      throw new Error("Enter an amount in ₹ for \"" + title + "\".");
    }
    var amountPaise = Math.round(Number(raw));
    if (amountPaise <= 0) throw new Error("Amount for \"" + title + "\" must be more than ₹0.");
    if (!Number.isSafeInteger(amountPaise)) throw new Error("Amount for \"" + title + "\" is too large.");

    var payer = resolveFriend(
      firstDefined(e, ["payerId", "paidBy", "payer", "payerName"]), idx,
      "Who paid for \"" + title + "\"");

    var sharerRefs = firstDefined(e, ["sharerIds", "sharedBy", "sharers", "splitAmong", "sharedWith"]);
    var sharers;
    if (sharerRefs === undefined || sharerRefs === null) {
      sharers = list.slice(); /* omitted = everyone shares */
    } else {
      if (!Array.isArray(sharerRefs) || sharerRefs.length === 0) {
        throw new Error("Select at least one friend who shares \"" + title + "\".");
      }
      var seen = {};
      sharers = [];
      sharerRefs.forEach(function (ref) {
        var f = resolveFriend(ref, idx, "A sharer of \"" + title + "\"");
        if (!seen[f.id]) { seen[f.id] = 1; sharers.push(f); }
      });
    }
    return {
      title: title, amountPaise: amountPaise,
      payerId: payer.id, payerName: payer.name,
      sharerIds: sharers.map(function (f) { return f.id; }),
      sharerNames: sharers.map(function (f) { return f.name; })
    };
  }

  function normBalances(balances) {
    var entries = [];
    function push(id, name, value) {
      if (value === undefined || value === null || !isFinite(Number(value))) {
        throw new Error("Balance for \"" + name + "\" must be a number of paise.");
      }
      entries.push({ id: String(id), name: String(name), balancePaise: Math.round(Number(value)) });
    }
    var src = balances;
    if (src && !Array.isArray(src) && typeof src === "object" &&
        (Array.isArray(src.rows) || src.balances !== undefined)) {
      src = Array.isArray(src.rows) ? src.rows : src.balances;
    }
    if (Array.isArray(src)) {
      src.forEach(function (r) {
        if (!r || typeof r !== "object") throw new Error("Balances must be rows or a name-to-paise object.");
        var name = trimStr(r.name != null ? r.name : r.id);
        if (!name) throw new Error("Every balance needs a friend name.");
        push(r.id != null ? r.id : name, name,
          firstDefined(r, ["balancePaise", "balance"]));
      });
    } else if (src && typeof src === "object") {
      Object.keys(src).forEach(function (k) {
        var v = src[k];
        push(k, k, (v && typeof v === "object")
          ? firstDefined(v, ["balancePaise", "balance"]) : v);
      });
    } else {
      throw new Error("Balances must be rows or a name-to-paise object.");
    }
    if (entries.length < 2) throw new Error("Add at least 2 friends to settle up.");
    return entries;
  }

  function settle(balances) {
    var work = normBalances(balances).map(function (e) {
      return { id: e.id, name: e.name, balancePaise: e.balancePaise };
    });
    var sum = work.reduce(function (s, e) { return s + e.balancePaise; }, 0);
    if (sum !== 0) {
      throw new Error("Balances must add up to zero to settle up (they add up to " +
        formatPaise(sum) + ").");
    }
    var payments = [];
    for (var guard = 0; guard < 10000; guard++) {
      var ower = null, receiver = null;
      work.forEach(function (e) {
        if (e.balancePaise < 0 && (!ower || e.balancePaise < ower.balancePaise)) ower = e;
        if (e.balancePaise > 0 && (!receiver || e.balancePaise > receiver.balancePaise)) receiver = e;
      });
      if (!ower || !receiver) break;
      var amountPaise = Math.min(-ower.balancePaise, receiver.balancePaise);
      payments.push({
        from: ower.name, to: receiver.name,
        fromId: ower.id, toId: receiver.id,
        fromName: ower.name, toName: receiver.name,
        amountPaise: amountPaise, amount: amountPaise,
        amountRupees: amountPaise / 100,
        text: ower.name + " pays " + receiver.name + " " + formatPaise(amountPaise)
      });
      ower.balancePaise += amountPaise;
      receiver.balancePaise -= amountPaise;
    }
    return payments;
  }

  function compute(friends, expenses) {
    var list = normFriends(friends);
    var idx = friendIndex(list);
    if (!Array.isArray(expenses)) throw new Error("Add at least one expense.");
    var rows = list.map(function (f) {
      return { id: f.id, name: f.name, paidPaise: 0, sharePaise: 0, balancePaise: 0 };
    });
    var rowById = {};
    rows.forEach(function (r) { rowById[r.id] = r; });

    var totalPaise = 0;
    var norm = expenses.map(function (e) { return normExpense(e, list, idx); });
    norm.forEach(function (e) {
      totalPaise += e.amountPaise;
      rowById[e.payerId].paidPaise += e.amountPaise;
      var n = e.sharerIds.length;
      var base = Math.floor(e.amountPaise / n);
      var leftover = e.amountPaise - base * n; /* 0 <= leftover < n */
      e.sharerIds.forEach(function (id, i) {
        rowById[id].sharePaise += base + (i < leftover ? 1 : 0);
      });
    });

    var balances = {};
    rows.forEach(function (r) {
      r.balancePaise = r.paidPaise - r.sharePaise;
      r.paid = r.paidPaise; r.share = r.sharePaise; r.balance = r.balancePaise;
      balances[r.id] = r.balancePaise;
    });
    return {
      totalPaise: totalPaise, total: totalPaise,
      friends: list, expenses: norm, rows: rows, balances: balances,
      payments: settle(rows)
    };
  }

  rootObj.TFASplitBill = {
    compute: compute, settle: settle,
    formatPaise: formatPaise, parseAmountToPaise: parseAmountToPaise
  };

  /* ---------------- UI ---------------- */
  if (!rootObj.TFA || !rootObj.TFA.register) return;

  rootObj.TFA.register("split-bill-friend", function (root, h) {
    var friends = [];        /* [{ id, name }] */
    var expenses = [];       /* [{ id, title, amountPaise, payerId, sharerIds }] */
    var editingId = null;
    var nextFriend = 1, nextExpense = 1;
    var sharerChecked = {};  /* friendId -> bool, for the expense form */
    var lastResult = null;   /* last compute() output, for copy/share */

    function fmt(paise) { /* h.inr style, 2 decimals when there are paise */
      var p = Math.round(paise);
      if (p % 100 === 0) return p < 0 ? "−" + h.inr(-p / 100) : h.inr(p / 100);
      return (p < 0 ? "−₹" : "₹") + h.fmtNum(Math.abs(p) / 100, 2);
    }
    function big(b) { b.style.minHeight = "48px"; b.style.padding = "12px 20px"; return b; }
    function friendName(id) {
      for (var i = 0; i < friends.length; i++) if (friends[i].id === id) return friends[i].name;
      return "Someone";
    }

    /* --- skeleton --- */
    var intro = h.note("Going on a trip together? Add your friends, note who paid for what and who shares each expense — Split Bill Friend works out the fewest payments so everyone settles up. Amounts are split exactly to the paise, and everything stays in your browser.");

    var errBox = h.el("div", null, "");
    errBox.setAttribute("role", "alert");
    errBox.hidden = true;
    errBox.style.cssText = "background:#fdecec;color:var(--danger,#dc2626);border:1px solid #f5c2c2;border-radius:12px;padding:12px 14px;margin:0 0 16px;font-weight:600";
    function clearErr() { errBox.hidden = true; errBox.textContent = ""; }
    function fail(msg) { /* inline message + toast via h.btn's error handling */
      errBox.textContent = msg; errBox.hidden = false;
      throw new Error(msg);
    }
    function safe(fn) { return function () { try { fn(); } catch (e) { h.toast(e.message || String(e), true); } }; }

    function stepHead(n, text) {
      var w = h.el("div", null, "");
      w.style.cssText = "display:flex;align-items:center;gap:10px;margin:22px 0 12px";
      var badge = h.el("span", null, String(n));
      badge.style.cssText = "flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;font-size:15px;background:linear-gradient(135deg,var(--brand,#0b7a5c),var(--accent,#f59e0b));box-shadow:0 2px 8px rgba(11,122,92,.35)";
      var label = h.el("span", null, h.esc(text));
      label.style.cssText = "font-size:17px;font-weight:800";
      w.append(badge, label);
      return w;
    }
    function flexRow() {
      var w = h.el("div", null, "");
      w.style.cssText = "display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end";
      return w;
    }

    /* top actions */
    var sampleBtn = big(h.btn("✨ Try sample data", function () { loadSample(); }, "ghost"));
    var clearBtn = big(h.btn("Clear all", function () { clearAll(); }, "danger"));
    var topActions = h.actions(sampleBtn, clearBtn);
    var sampleHint = h.note("Sample data loads a small Friend A / B / C trip you can edit. It replaces the current list.");

    /* step 1: friends */
    var nameInput = h.input("text", "", "Friend's name, e.g. Friend A");
    nameInput.maxLength = 40;
    nameInput.style.minHeight = "48px";
    var addFriendBtn = big(h.btn("➕ Add friend", function () { addFriend(); }));
    var friendRow = flexRow();
    var nameField = h.field("Friend name", nameInput);
    nameField.style.flex = "1 1 200px"; nameField.style.marginBottom = "0";
    friendRow.append(nameField, addFriendBtn);
    var friendList = h.el("div", null, "");
    friendList.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 4px";
    var friendNote = h.note("Add at least 2 friends. A friend who is part of any expense can't be removed until you edit or delete those expenses first — that keeps everyone's shares correct.");

    /* step 2: expense form */
    var titleInput = h.input("text", "", "e.g. Hotel, Dinner, Taxi");
    titleInput.maxLength = 80;
    titleInput.style.minHeight = "48px";
    var amountInput = h.input("number", "", "0.00");
    amountInput.min = "0"; amountInput.step = "0.01";
    amountInput.setAttribute("inputmode", "decimal");
    amountInput.style.minHeight = "48px";
    var payerSelect = h.el("select", "input");
    payerSelect.style.minHeight = "48px";
    var titleField = h.field("Expense title", titleInput);
    titleField.style.flex = "2 1 180px"; titleField.style.marginBottom = "0";
    var amountField = h.field("Amount (₹)", amountInput);
    amountField.style.flex = "1 1 130px"; amountField.style.marginBottom = "0";
    var payerField = h.field("Who paid?", payerSelect);
    payerField.style.flex = "1 1 160px"; payerField.style.marginBottom = "0";
    var formRow = flexRow();
    formRow.append(titleField, amountField, payerField);

    var sharerBox = h.el("div", null, "");
    sharerBox.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
    var sharerField = h.field("Who shares this expense?", sharerBox,
      "Everyone is selected by default — untick anyone who doesn't share this one.");
    sharerField.style.marginTop = "14px";

    var submitBtn = big(h.btn("➕ Add expense", function () { submitExpense(); }));
    var cancelBtn = big(h.btn("Cancel edit", function () { resetForm(); clearErr(); }, "ghost"));
    /* .btn sets display:inline-block, which overrides [hidden] — toggle style */
    function setCancelVisible(v) { cancelBtn.style.display = v ? "" : "none"; }
    setCancelVisible(false);
    var formActions = h.actions(submitBtn, cancelBtn);
    var formCard = h.el("div", null, "");
    formCard.append(formRow, sharerField, formActions);

    /* step 3 + 4 */
    var expenseList = h.el("div", null, "");
    var out = h.resultBox();

    root.append(intro, errBox, topActions, sampleHint,
      stepHead(1, "Friends"), friendRow, friendList, friendNote,
      stepHead(2, "Add an expense"), formCard,
      stepHead(3, "Expenses"), expenseList,
      stepHead(4, "Settlement"), out);

    /* --- friends --- */
    function addFriend() {
      clearErr();
      var name = nameInput.value.trim().replace(/\s+/g, " ");
      if (!name) fail("Type a friend's name first.");
      if (name.length > 40) fail("That name is too long — keep it under 40 characters.");
      var dupe = friends.some(function (f) { return f.name.toLowerCase() === name.toLowerCase(); });
      if (dupe) fail("\"" + name + "\" is already in the list. Names must be different.");
      var friend = { id: "f" + (nextFriend++), name: name };
      friends.push(friend);
      sharerChecked[friend.id] = true; /* new friends share by default */
      nameInput.value = "";
      nameInput.focus();
      renderAll();
    }

    function removeFriend(friend) {
      clearErr();
      var usedIn = expenses.filter(function (e) {
        return e.payerId === friend.id || e.sharerIds.indexOf(friend.id) !== -1;
      });
      if (usedIn.length) {
        fail(friend.name + " is part of " + usedIn.length + " expense" +
          (usedIn.length === 1 ? "" : "s") + " (" +
          usedIn.map(function (e) { return e.title; }).join(", ") +
          "), so they can't be removed yet. Edit or delete those expenses first — this keeps everyone's shares correct.");
      }
      friends = friends.filter(function (f) { return f.id !== friend.id; });
      delete sharerChecked[friend.id];
      h.toast(friend.name + " removed");
      renderAll();
    }

    function renderFriends() {
      friendList.innerHTML = "";
      if (!friends.length) {
        var empty = h.el("span", "hint", "No friends yet — add your first friend above, or tap “Try sample data”.");
        friendList.appendChild(empty);
        return;
      }
      friends.forEach(function (f) {
        var chip = h.el("span", null, "");
        chip.style.cssText = "display:inline-flex;align-items:center;gap:4px;min-height:48px;padding:4px 4px 4px 16px;border:1.5px solid var(--line,#e3e9f0);border-radius:999px;background:linear-gradient(180deg,#fff,#f2f8f5);font-weight:700;max-width:100%";
        var label = h.el("span", null, h.esc(f.name));
        label.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
        var rm = big(h.btn("✕", function () { removeFriend(f); }, "ghost"));
        rm.style.width = "48px"; rm.style.padding = "0"; rm.style.borderRadius = "999px";
        rm.setAttribute("aria-label", "Remove " + f.name);
        rm.title = "Remove " + f.name;
        chip.append(label, rm);
        friendList.appendChild(chip);
      });
    }

    /* --- expense form --- */
    function renderPayerOptions() {
      var prev = payerSelect.value;
      payerSelect.innerHTML = "";
      if (!friends.length) {
        var none = h.el("option", null, "Add friends first");
        none.value = "";
        payerSelect.appendChild(none);
        return;
      }
      friends.forEach(function (f) {
        var opt = h.el("option", null, h.esc(f.name));
        opt.value = f.id;
        payerSelect.appendChild(opt);
      });
      payerSelect.value = friends.some(function (f) { return f.id === prev; }) ? prev : friends[0].id;
    }

    function renderSharers() {
      sharerBox.innerHTML = "";
      if (!friends.length) {
        sharerBox.appendChild(h.el("span", "hint", "Add friends first — then choose who shares each expense."));
        return;
      }
      friends.forEach(function (f) {
        if (sharerChecked[f.id] === undefined) sharerChecked[f.id] = true;
        var c = h.checkbox(f.name, sharerChecked[f.id]);
        c.wrap.style.cssText = "display:inline-flex;align-items:center;gap:9px;min-height:48px;padding:6px 16px 6px 12px;margin:0;border:1.5px solid var(--line,#e3e9f0);border-radius:999px;background:#fff;cursor:pointer;font-weight:600;max-width:100%";
        c.input.style.width = "20px"; c.input.style.height = "20px"; c.input.style.flex = "none";
        c.input.addEventListener("change", function () { sharerChecked[f.id] = c.input.checked; });
        sharerBox.appendChild(c.wrap);
      });
    }

    function resetForm() {
      editingId = null;
      titleInput.value = "";
      amountInput.value = "";
      sharerChecked = {};
      friends.forEach(function (f) { sharerChecked[f.id] = true; });
      submitBtn.textContent = "➕ Add expense";
      setCancelVisible(false);
      renderPayerOptions();
      renderSharers();
    }

    function submitExpense() {
      clearErr();
      if (friends.length < 2) fail("Add at least 2 friends before adding expenses.");
      var title = titleInput.value.trim().replace(/\s+/g, " ") || "Expense";
      var amountPaise;
      try { amountPaise = parseAmountToPaise(amountInput.value); }
      catch (e) { fail(e.message); }
      var payerId = payerSelect.value;
      if (!payerId || !friends.some(function (f) { return f.id === payerId; })) {
        fail("Choose who paid for \"" + title + "\".");
      }
      var sharerIds = friends.filter(function (f) { return sharerChecked[f.id]; })
        .map(function (f) { return f.id; });
      if (!sharerIds.length) fail("Select at least one friend who shares \"" + title + "\".");

      if (editingId) {
        expenses = expenses.map(function (e) {
          return e.id === editingId
            ? { id: e.id, title: title, amountPaise: amountPaise, payerId: payerId, sharerIds: sharerIds }
            : e;
        });
        h.toast("Expense updated");
      } else {
        expenses.push({ id: "e" + (nextExpense++), title: title, amountPaise: amountPaise, payerId: payerId, sharerIds: sharerIds });
        h.toast("Expense added");
      }
      resetForm();
      titleInput.focus();
      renderAll();
    }

    function editExpense(exp) {
      clearErr();
      editingId = exp.id;
      titleInput.value = exp.title;
      amountInput.value = (exp.amountPaise / 100).toFixed(2).replace(/\.00$/, "");
      sharerChecked = {};
      friends.forEach(function (f) { sharerChecked[f.id] = exp.sharerIds.indexOf(f.id) !== -1; });
      submitBtn.textContent = "💾 Save changes";
      setCancelVisible(true);
      renderPayerOptions();
      payerSelect.value = exp.payerId;
      renderSharers();
      if (formCard.scrollIntoView) formCard.scrollIntoView({ behavior: "smooth", block: "start" });
      titleInput.focus();
    }

    function deleteExpense(exp) {
      clearErr();
      expenses = expenses.filter(function (e) { return e.id !== exp.id; });
      if (editingId === exp.id) resetForm();
      h.toast("\"" + exp.title + "\" deleted");
      renderAll();
    }

    function renderExpenses() {
      expenseList.innerHTML = "";
      if (!expenses.length) {
        expenseList.appendChild(h.note("No expenses yet. Add your first one above — hotel, food, travel, anything the group shared."));
        return;
      }
      expenses.forEach(function (e) {
        var card = h.el("div", null, "");
        card.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;border:1.5px solid var(--line,#e3e9f0);border-radius:14px;padding:12px 14px;margin:0 0 10px;background:linear-gradient(180deg,#fff,#f7faf8)";
        var info = h.el("div", null, "");
        info.style.cssText = "flex:1 1 220px;min-width:0";
        var head = h.el("div", null,
          "<strong>" + h.esc(e.title) + "</strong> · " + h.esc(fmt(e.amountPaise)));
        head.style.cssText = "font-size:16px;overflow-wrap:anywhere";
        var sharedBy = e.sharerIds.length === friends.length
          ? "everyone (" + friends.length + ")"
          : e.sharerIds.map(friendName).join(", ");
        var sub = h.el("div", "hint",
          "Paid by " + h.esc(friendName(e.payerId)) + " · Shared by " + h.esc(sharedBy));
        sub.style.overflowWrap = "anywhere";
        info.append(head, sub);
        var btns = h.el("div", null, "");
        btns.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
        btns.append(
          big(h.btn("✏️ Edit", function () { editExpense(e); }, "ghost")),
          big(h.btn("🗑 Delete", function () { deleteExpense(e); }, "danger"))
        );
        card.append(info, btns);
        expenseList.appendChild(card);
      });
    }

    /* --- settlement output --- */
    function balanceText(paise) { /* signed amount; legend under the table explains it */
      return paise > 0 ? "+" + fmt(paise) : fmt(paise);
    }

    function resultText(r) {
      var lines = ["🧾 *Split Bill Friend — trip settlement*",
        "Total trip cost: " + fmt(r.totalPaise), "", "*Balances*"];
      r.rows.forEach(function (row) {
        var tail = row.balancePaise > 0 ? "gets back " + fmt(row.balancePaise)
          : row.balancePaise < 0 ? "owes " + fmt(-row.balancePaise) : "settled up";
        lines.push("• " + row.name + ": paid " + fmt(row.paidPaise) +
          ", share " + fmt(row.sharePaise) + " → " + tail);
      });
      lines.push("", "*Who pays whom*");
      if (!r.payments.length) lines.push("🎉 All settled — nobody owes anything.");
      r.payments.forEach(function (p) {
        lines.push("• " + p.from + " pays " + p.to + " " + fmt(p.amountPaise));
      });
      return lines.join("\n");
    }

    function renderResult() {
      lastResult = null;
      if (friends.length < 2) {
        h.show(out, "<h3>Settlement</h3><p class='note'>Add at least 2 friends and one expense, and the settlement will appear here automatically.</p>");
        return;
      }
      if (!expenses.length) {
        h.show(out, "<h3>Settlement</h3><p class='note'>Add your first expense above — who paid, how much, and who shares it — and the settlement will appear here automatically.</p>");
        return;
      }
      var r;
      try { r = compute(friends, expenses); }
      catch (e) {
        h.show(out, "<h3>Settlement</h3><p class='note'>" + h.esc(e.message) + "</p>");
        return;
      }
      lastResult = r;
      var html = "<h3>Settlement</h3>" +
        h.statsRow([
          ["Total trip cost", fmt(r.totalPaise)],
          ["Friends", String(friends.length)],
          ["Expenses", String(expenses.length)],
          ["Payments to settle", String(r.payments.length)]
        ]) +
        h.table(["Friend", "Paid", "Share", "Balance"], r.rows.map(function (row) {
          return [row.name, fmt(row.paidPaise), fmt(row.sharePaise), balanceText(row.balancePaise)];
        })) +
        "<p class='note'>Balance = paid − share. <strong>+</strong> means they get money back, <strong>−</strong> means they owe, ₹0 is settled.</p>" +
        "<h3 style='margin-top:18px'>Who pays whom</h3>";
      if (!r.payments.length) {
        html += "<p>🎉 All settled — nobody owes anything.</p>";
      } else {
        html += "<ul style='margin:6px 0 4px;padding-left:22px;line-height:1.9'>" +
          r.payments.map(function (p) {
            return "<li><strong>" + h.esc(p.from) + "</strong> pays <strong>" +
              h.esc(p.to) + "</strong> " + h.esc(fmt(p.amountPaise)) + "</li>";
          }).join("") + "</ul>" +
          "<p class='note'>That's the fewest payments needed — biggest ower pays biggest receiver first.</p>";
      }
      h.show(out, html);
      /* keep money columns intact on narrow phones: scroll, don't squeeze */
      var wrap = out.querySelector(".table-wrap");
      if (wrap) {
        wrap.style.overflowX = "auto";
        var tbl = wrap.querySelector("table");
        if (tbl) {
          tbl.style.width = "100%";
          tbl.style.fontSize = "14.5px";
          tbl.querySelectorAll("tr").forEach(function (tr) {
            tr.querySelectorAll("th,td").forEach(function (c, i) {
              c.style.padding = "8px 6px";
              if (i === 0) { c.style.overflowWrap = "anywhere"; } /* long names wrap */
              else c.style.whiteSpace = "nowrap"; /* money never breaks mid-number */
            });
          });
        }
      }
      var copyBtn = big(h.btn("📤 Copy / share result", function () {
        if (!lastResult) fail("Add friends and expenses first, then copy the result.");
        var text = resultText(lastResult);
        if (navigator.share) {
          return navigator.share({ title: "Split Bill Friend — trip settlement", text: text })
            .catch(function (e) {
              if (e && e.name === "AbortError") return; /* user closed the share sheet */
              return h.copyText(text); /* share unavailable here — fall back to clipboard */
            });
        }
        return h.copyText(text);
      }));
      copyBtn.style.marginTop = "12px";
      out.appendChild(copyBtn);
      out.appendChild(h.note("Formatted for WhatsApp — paste it straight into your group chat."));
    }

    function renderAll() {
      renderFriends();
      renderPayerOptions();
      renderSharers();
      renderExpenses();
      renderResult();
    }

    /* --- sample / clear --- */
    function loadSample() {
      clearErr();
      friends = [
        { id: "f1", name: "Friend A" },
        { id: "f2", name: "Friend B" },
        { id: "f3", name: "Friend C" }
      ];
      nextFriend = 4;
      expenses = [
        { id: "e1", title: "Hotel", amountPaise: 600000, payerId: "f1", sharerIds: ["f1", "f2", "f3"] },
        { id: "e2", title: "Dinner", amountPaise: 180000, payerId: "f2", sharerIds: ["f1", "f2", "f3"] },
        { id: "e3", title: "Taxi", amountPaise: 90000, payerId: "f3", sharerIds: ["f1", "f3"] }
      ];
      nextExpense = 4;
      resetForm();
      renderAll();
      h.toast("Sample trip loaded — edit anything, or clear it and add your own.");
    }

    function clearAll() {
      clearErr();
      friends = [];
      expenses = [];
      nextFriend = 1;
      nextExpense = 1;
      nameInput.value = "";
      resetForm();
      renderAll();
      h.toast("Cleared — start fresh.");
    }

    /* Enter key submits, like a form */
    nameInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); safe(addFriend)(); }
    });
    [titleInput, amountInput].forEach(function (inp) {
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); safe(submitExpense)(); }
      });
    });

    renderAll();
  });
})();
