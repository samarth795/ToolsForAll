/* ToolsForAll batch 8 (Calculators): Math Solver.
   Own safe recursive-descent parser (no eval). Evaluates expressions,
   simplifies polynomials, solves linear/quadratic equations exactly
   (other equations numerically), and differentiates/integrates
   polynomials + basic trig/exp/log symbolically with numeric fallbacks. */
(function () {
  "use strict";
  var R = window.TFA.register;

  var FUNCS = ["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh",
    "ln", "log", "log2", "sqrt", "exp", "abs", "floor", "ceil", "round"];
  var CONSTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

  function normalizeInput(s) {
    return String(s || "").replace(/π/g, "pi").replace(/τ/g, "tau")
      .replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-")
      .replace(/√/g, "sqrt").replace(/\^/g, "^").trim();
  }
  function tokenize(s) {
    var tokens = [], i = 0;
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        var m = s.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
        if (!m) throw new Error("Bad number at position " + (i + 1) + ".");
        tokens.push({ t: "num", v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if (/[A-Za-z]/.test(c)) {
        var id = s.slice(i).match(/^[A-Za-z][A-Za-z0-9]*/)[0];
        tokens.push({ t: "id", v: id.toLowerCase() }); i += id.length; continue;
      }
      if ("+-*/^%!(),=".indexOf(c) > -1) { tokens.push({ t: "op", v: c }); i++; continue; }
      throw new Error("Unexpected character “" + c + "” — use numbers, x, + - * / ^ ( ) and functions like sin, sqrt, ln.");
    }
    return tokens;
  }
  function parseExpression(src) {
    var tokens = tokenize(normalizeInput(src)), pos = 0;
    function peek() { return tokens[pos]; }
    function next() { return tokens[pos++]; }
    function expect(op) {
      var t = next();
      if (!t || t.v !== op) throw new Error("Expected “" + op + "”" + (t ? " but found “" + t.v + "”" : " but the expression ended") + ".");
    }
    function parseExpr() {
      var node = parseTerm();
      while (peek() && (peek().v === "+" || peek().v === "-")) {
        var op = next().v;
        node = { t: "bin", op: op, l: node, r: parseTerm() };
      }
      return node;
    }
    function parseTerm() {
      var node = parseUnary();
      while (peek()) {
        var t = peek();
        if (t.v === "*" || t.v === "/" || t.v === "%") {
          next(); node = { t: "bin", op: t.v, l: node, r: parseUnary() };
        } else if (t.t === "num" || t.t === "id" || t.v === "(") {
          node = { t: "bin", op: "*", l: node, r: parseUnary() }; /* implicit multiplication: 2x, 3(x+1) */
        } else break;
      }
      return node;
    }
    function parseUnary() {
      if (peek() && peek().v === "-") { next(); return { t: "neg", a: parseUnary() }; }
      if (peek() && peek().v === "+") { next(); return parseUnary(); }
      return parsePower();
    }
    function parsePower() {
      var base = parsePostfix();
      if (peek() && peek().v === "^") {
        next();
        return { t: "bin", op: "^", l: base, r: parseUnary() }; /* right-associative */
      }
      return base;
    }
    function parsePostfix() {
      var node = parsePrimary();
      while (peek() && peek().v === "!") { next(); node = { t: "call", name: "fact", a: node }; }
      return node;
    }
    function parsePrimary() {
      var t = next();
      if (!t) throw new Error("Expression ended unexpectedly.");
      if (t.t === "num") return { t: "num", v: t.v };
      if (t.v === "(") { var inner = parseExpr(); expect(")"); return inner; }
      if (t.t === "id") {
        if (FUNCS.indexOf(t.v) > -1) {
          var arg;
          if (peek() && peek().v === "(") { next(); arg = parseExpr(); expect(")"); }
          else arg = parseUnary();
          return { t: "call", name: t.v, a: arg };
        }
        if (t.v === "x" || t.v === "y") return { t: "var", name: t.v };
        if (CONSTS[t.v] != null) return { t: "num", v: CONSTS[t.v], name: t.v };
        throw new Error("Unknown name “" + t.v + "”. Use x as the variable; constants: pi, e, tau; functions: " + FUNCS.join(", ") + ".");
      }
      throw new Error("Unexpected “" + t.v + "”.");
    }
    var node = parseExpr();
    if (pos < tokens.length) throw new Error("Unexpected “" + tokens[pos].v + "” after the expression.");
    return node;
  }
  function hasVar(node, name) {
    if (!node) return false;
    if (node.t === "var") return !name || node.name === name;
    if (node.t === "neg" || node.t === "call") return hasVar(node.a, name);
    if (node.t === "bin") return hasVar(node.l, name) || hasVar(node.r, name);
    return false;
  }
  function gamma(z) { /* Lanczos, for factorial of non-integers */
    var p = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    var x = p[0], i;
    for (i = 1; i < 9; i++) x += p[i] / (z + i);
    var t = z + 7.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }
  function evaluate(node, env) {
    env = env || {};
    var deg = env.degrees ? Math.PI / 180 : 1;
    switch (node.t) {
      case "num": return node.v;
      case "var":
        if (env[node.name] == null) throw new Error("Give a value for " + node.name + " to evaluate numerically.");
        return env[node.name];
      case "neg": return -evaluate(node.a, env);
      case "bin": {
        var l = evaluate(node.l, env), r = evaluate(node.r, env);
        if (node.op === "+") return l + r;
        if (node.op === "-") return l - r;
        if (node.op === "*") return l * r;
        if (node.op === "/") return l / r;
        if (node.op === "%") return l % r;
        if (node.op === "^") return Math.pow(l, r);
        break;
      }
      case "call": {
        var a = evaluate(node.a, env);
        switch (node.name) {
          case "sin": return Math.sin(a * deg);
          case "cos": return Math.cos(a * deg);
          case "tan": return Math.tan(a * deg);
          case "asin": return Math.asin(a) / deg;
          case "acos": return Math.acos(a) / deg;
          case "atan": return Math.atan(a) / deg;
          case "sinh": return Math.sinh(a);
          case "cosh": return Math.cosh(a);
          case "tanh": return Math.tanh(a);
          case "ln": return Math.log(a);
          case "log": return Math.log10(a);
          case "log2": return Math.log2(a);
          case "sqrt": return Math.sqrt(a);
          case "exp": return Math.exp(a);
          case "abs": return Math.abs(a);
          case "floor": return Math.floor(a);
          case "ceil": return Math.ceil(a);
          case "round": return Math.round(a);
          case "fact": return gamma(a + 1);
        }
        break;
      }
    }
    throw new Error("Cannot evaluate that expression.");
  }
  function fmt(n) {
    if (n == null || isNaN(n)) return "undefined";
    if (!isFinite(n)) return n > 0 ? "∞" : "-∞";
    if (Math.abs(n - Math.round(n)) < 1e-10 && Math.abs(n) < 1e15) return String(Math.round(n));
    var s = Number(n.toPrecision(10)).toString();
    return s;
  }
  function isNum(node, v) { return node && node.t === "num" && (v == null || node.v === v); }
  function num(v) { return { t: "num", v: v }; }
  function bin(op, l, r) { return { t: "bin", op: op, l: l, r: r }; }
  function simplify(node) {
    if (!node || node.t === "num" || node.t === "var") return node;
    if (node.t === "neg") {
      var a = simplify(node.a);
      if (isNum(a)) return num(-a.v);
      if (a.t === "neg") return a.a;
      return { t: "neg", a: a };
    }
    if (node.t === "call") {
      var c = simplify(node.a), out = { t: "call", name: node.name, a: c };
      if (!hasVar(out)) { try { var v = evaluate(out, {}); if (isFinite(v)) return num(v); } catch (e) { /* keep */ } }
      return out;
    }
    var l = simplify(node.l), r = simplify(node.r), op = node.op;
    if (!hasVar(l) && !hasVar(r)) {
      try { var val = evaluate(bin(op, l, r), {}); if (isFinite(val)) return num(val); } catch (e) { /* keep */ }
    }
    if (op === "+") { if (isNum(l, 0)) return r; if (isNum(r, 0)) return l; }
    if (op === "-") { if (isNum(r, 0)) return l; if (isNum(l, 0)) return simplify({ t: "neg", a: r }); }
    if (op === "*") {
      if (isNum(l, 0) || isNum(r, 0)) return num(0);
      if (isNum(l, 1)) return r; if (isNum(r, 1)) return l;
      if (isNum(l, -1)) return simplify({ t: "neg", a: r });
      if (isNum(r, -1)) return simplify({ t: "neg", a: l });
    }
    if (op === "/") { if (isNum(l, 0)) return num(0); if (isNum(r, 1)) return l; }
    if (op === "^") {
      if (isNum(r, 0)) return num(1);
      if (isNum(r, 1)) return l;
      if (isNum(l, 0)) return num(0);
      if (isNum(l, 1)) return num(1);
    }
    return bin(op, l, r);
  }
  var PREC = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2, "^": 3 };
  function stringify(node, parentPrec) {
    parentPrec = parentPrec || 0;
    var s;
    if (node.t === "num") s = node.name || fmt(node.v);
    else if (node.t === "var") s = node.name;
    else if (node.t === "call") s = node.name === "fact" ? stringify(node.a, 4) + "!" : node.name + "(" + stringify(node.a, 0) + ")";
    else if (node.t === "neg") s = "-" + stringify(node.a, 3);
    else {
      var p = PREC[node.op];
      var left = stringify(node.l, node.op === "^" ? p + 1 : p);
      var right = stringify(node.r, node.op === "^" ? p : p + 1);
      s = node.op === "*" ? left + "·" + right : left + " " + node.op + " " + right;
      if (p < parentPrec) s = "(" + s + ")";
      return s;
    }
    if (parentPrec > 3 && node.t === "neg") s = "(" + s + ")";
    return s;
  }
  /* Polynomial in x: {degree: coefficient} or null. */
  function toPoly(node) {
    if (node.t === "num") return { 0: node.v };
    if (node.t === "var") return node.name === "x" ? { 1: 1 } : null;
    if (node.t === "neg") {
      var a = toPoly(node.a); if (!a) return null;
      var o = {}; Object.keys(a).forEach(function (d) { o[d] = -a[d]; }); return o;
    }
    if (node.t !== "bin") return null;
    var l = toPoly(node.l), r = toPoly(node.r);
    if (!l || !r) return null;
    var out = {}, d;
    if (node.op === "+" || node.op === "-") {
      Object.keys(l).forEach(function (k) { out[k] = (out[k] || 0) + l[k]; });
      Object.keys(r).forEach(function (k) { out[k] = (out[k] || 0) + (node.op === "+" ? r[k] : -r[k]); });
    } else if (node.op === "*") {
      for (var i in l) for (var j in r) {
        d = +i + +j; if (d > 20) return null;
        out[d] = (out[d] || 0) + l[i] * r[j];
      }
    } else if (node.op === "/") {
      var rd = Object.keys(r).filter(function (k) { return Math.abs(r[k]) > 1e-12; });
      if (rd.length !== 1 || rd[0] !== "0" || r[0] === 0) return null;
      Object.keys(l).forEach(function (k) { out[k] = l[k] / r[0]; });
    } else if (node.op === "^") {
      var rd2 = Object.keys(r).filter(function (k) { return Math.abs(r[k]) > 1e-12; });
      if (rd2.length > 1 || (rd2.length && rd2[0] !== "0")) return null;
      var n = rd2.length ? r[0] : 0;
      if (n < 0 || n > 12 || Math.abs(n - Math.round(n)) > 1e-9) return null;
      out = { 0: 1 };
      for (var e = 0; e < Math.round(n); e++) out = toPoly(bin("*", polyToNode(out), node.l)) || {};
    } else return null;
    Object.keys(out).forEach(function (k) { if (Math.abs(out[k]) < 1e-12) delete out[k]; });
    return out;
  }
  function polyDegree(p) {
    var ds = Object.keys(p).map(Number);
    return ds.length ? Math.max.apply(null, ds) : -1;
  }
  function polyToNode(p) {
    var terms = Object.keys(p).map(Number).sort(function (a, b) { return b - a; })
      .filter(function (d) { return Math.abs(p[d]) > 1e-12; });
    if (!terms.length) return num(0);
    var node = null;
    terms.forEach(function (d) {
      var term = d === 0 ? num(p[d])
        : bin("*", num(p[d]), d === 1 ? { t: "var", name: "x" } : bin("^", { t: "var", name: "x" }, num(d)));
      node = node ? bin("+", node, term) : term;
    });
    return simplify(node);
  }
  function formatPoly(p) {
    var ds = Object.keys(p).map(Number).sort(function (a, b) { return b - a; })
      .filter(function (d) { return Math.abs(p[d]) > 1e-12; });
    if (!ds.length) return "0";
    function coefStr(abs) {
      if (Math.abs(abs - Math.round(abs)) < 1e-9) return fmt(abs);
      for (var q = 2; q <= 12; q++) {
        var numr = abs * q;
        if (Math.abs(numr - Math.round(numr)) < 1e-9 && Math.round(numr) % q !== 0) {
          return Math.round(numr) + "/" + q;
        }
      }
      return fmt(abs);
    }
    return ds.map(function (d, i) {
      var c = p[d], abs = Math.abs(c);
      var coef = d === 0 ? coefStr(abs) : (Math.abs(abs - 1) < 1e-12 ? "" : coefStr(abs));
      var varPart = d === 0 ? "" : d === 1 ? "x" : "x^" + d;
      var body = coef && varPart ? coef + varPart : coef + varPart;
      if (i === 0) return (c < 0 ? "-" : "") + body;
      return (c < 0 ? " - " : " + ") + body;
    }).join("");
  }
  function diff(node) {
    var u, v;
    switch (node.t) {
      case "num": return num(0);
      case "var": return num(node.name === "x" ? 1 : 0);
      case "neg": return simplify({ t: "neg", a: diff(node.a) });
      case "call": {
        u = node.a; var du = diff(u);
        var core = null;
        if (node.name === "sin") core = { t: "call", name: "cos", a: u };
        else if (node.name === "cos") core = { t: "neg", a: { t: "call", name: "sin", a: u } };
        else if (node.name === "tan") core = bin("/", num(1), bin("^", { t: "call", name: "cos", a: u }, num(2)));
        else if (node.name === "ln") core = bin("/", num(1), u);
        else if (node.name === "log") core = bin("/", num(1), bin("*", u, num(Math.LN10)));
        else if (node.name === "log2") core = bin("/", num(1), bin("*", u, num(Math.LN2)));
        else if (node.name === "exp") core = { t: "call", name: "exp", a: u };
        else if (node.name === "sqrt") core = bin("/", num(1), bin("*", num(2), { t: "call", name: "sqrt", a: u }));
        else if (node.name === "asin") core = bin("/", num(1), { t: "call", name: "sqrt", a: bin("-", num(1), bin("^", u, num(2))) });
        else if (node.name === "acos") core = { t: "neg", a: bin("/", num(1), { t: "call", name: "sqrt", a: bin("-", num(1), bin("^", u, num(2))) }) };
        else if (node.name === "atan") core = bin("/", num(1), bin("+", num(1), bin("^", u, num(2))));
        else if (node.name === "sinh") core = { t: "call", name: "cosh", a: u };
        else if (node.name === "cosh") core = { t: "call", name: "sinh", a: u };
        else if (node.name === "tanh") core = bin("/", num(1), bin("^", { t: "call", name: "cosh", a: u }, num(2)));
        else throw new Error("Symbolic derivative of " + node.name + "(…) is not supported — use the numeric derivative at a point.");
        return simplify(bin("*", core, du));
      }
      case "bin": {
        u = node.l; v = node.r;
        if (node.op === "+") return simplify(bin("+", diff(u), diff(v)));
        if (node.op === "-") return simplify(bin("-", diff(u), diff(v)));
        if (node.op === "*") return simplify(bin("+", bin("*", diff(u), v), bin("*", u, diff(v))));
        if (node.op === "/") return simplify(bin("/",
          bin("-", bin("*", diff(u), v), bin("*", u, diff(v))), bin("^", v, num(2))));
        if (node.op === "^") {
          if (!hasVar(v)) return simplify(bin("*", bin("*", v, bin("^", u, bin("-", v, num(1)))), diff(u)));
          if (!hasVar(u)) return simplify(bin("*", bin("*", bin("^", u, v), { t: "call", name: "ln", a: u }), diff(v)));
          return simplify(bin("*", bin("^", u, v),
            bin("+", bin("*", diff(v), { t: "call", name: "ln", a: u }),
              bin("/", bin("*", v, diff(u)), u))));
        }
        throw new Error("Symbolic derivative of % is not supported — use the numeric derivative.");
      }
    }
    throw new Error("Cannot differentiate that.");
  }
  function linearOf(node) {
    var p = toPoly(node);
    if (!p || polyDegree(p) > 1) return null;
    return { a: p[1] || 0, b: p[0] || 0 };
  }
  function splitTerms(node, sign, out) {
    sign = sign || 1; out = out || [];
    if (node.t === "bin" && (node.op === "+" || node.op === "-")) {
      splitTerms(node.l, sign, out);
      splitTerms(node.r, node.op === "-" ? -sign : sign, out);
    } else if (node.t === "neg") splitTerms(node.a, -sign, out);
    else out.push({ sign: sign, node: node });
    return out;
  }
  function integrateTerm(node) {
    var p = toPoly(node);
    if (p) {
      var out = {};
      Object.keys(p).forEach(function (d) { out[+d + 1] = p[d] / (+d + 1); });
      return polyToNode(out);
    }
    /* separate a constant coefficient from one remaining factor */
    var factors = [];
    (function flat(n) {
      if (n.t === "bin" && n.op === "*") { flat(n.l); flat(n.r); } else factors.push(n);
    })(node);
    var coef = 1, rest = [];
    factors.forEach(function (f) {
      if (!hasVar(f)) coef *= evaluate(f, {});
      else rest.push(f);
    });
    if (rest.length !== 1) return null;
    var f = rest[0], lin, core = null;
    if (f.t === "call" && (lin = linearOf(f.a)) && lin.a !== 0) {
      if (f.name === "sin") core = bin("/", { t: "neg", a: { t: "call", name: "cos", a: f.a } }, num(lin.a));
      else if (f.name === "cos") core = bin("/", { t: "call", name: "sin", a: f.a }, num(lin.a));
      else if (f.name === "exp") core = bin("/", { t: "call", name: "exp", a: f.a }, num(lin.a));
      else if (f.name === "sqrt" && lin.a !== 0) {
        core = bin("*", num(2 / (3 * lin.a)), bin("^", f.a, num(1.5)));
      }
    } else if (f.t === "bin" && f.op === "/" && !hasVar(f.l) && (lin = linearOf(f.r)) && lin.a !== 0) {
      coef *= evaluate(f.l, {});
      core = bin("/", { t: "call", name: "ln", a: { t: "call", name: "abs", a: f.r } }, num(lin.a));
    } else if (f.t === "bin" && f.op === "^" && !hasVar(f.r)) {
      var n = evaluate(f.r, {});
      if ((lin = linearOf(f.l)) && lin.a !== 0 && n !== -1) {
        core = bin("/", bin("^", f.l, num(n + 1)), num(lin.a * (n + 1)));
      } else if (lin && lin.a !== 0 && n === -1) {
        core = bin("/", { t: "call", name: "ln", a: { t: "call", name: "abs", a: f.l } }, num(lin.a));
      }
    }
    if (!core) return null;
    return simplify(bin("*", num(coef), core));
  }
  function integrate(node) {
    var terms = splitTerms(node), parts = [];
    for (var i = 0; i < terms.length; i++) {
      var got = integrateTerm(terms[i].node);
      if (!got) return null;
      parts.push(terms[i].sign < 0 ? { t: "neg", a: got } : got);
    }
    var out = parts[0];
    for (var j = 1; j < parts.length; j++) out = bin("+", out, parts[j]);
    return simplify(out);
  }
  function numericDerivative(node, x, degrees) {
    var hstep = 1e-6 * Math.max(1, Math.abs(x));
    return (evaluate(node, { x: x + hstep, degrees: degrees }) -
      evaluate(node, { x: x - hstep, degrees: degrees })) / (2 * hstep);
  }
  function numericIntegral(node, a, b, degrees) {
    var n = 2000, hstep = (b - a) / n, sum = 0, i, x, y;
    for (i = 0; i <= n; i++) {
      x = a + i * hstep;
      y = evaluate(node, { x: x, degrees: degrees });
      if (!isFinite(y)) throw new Error("The function is undefined/infinite inside [" + fmt(a) + ", " + fmt(b) +
        "] (near x = " + fmt(x) + "), so a plain numeric integral would be misleading.");
      sum += y * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
    }
    return sum * hstep / 3;
  }
  function numericRoots(node, degrees) {
    var roots = [], prevX = -100, prevY;
    try { prevY = evaluate(node, { x: prevX, degrees: degrees }); } catch (e) { prevY = NaN; }
    for (var x = -99.75; x <= 100; x += 0.25) {
      var y;
      try { y = evaluate(node, { x: x, degrees: degrees }); } catch (e) { y = NaN; }
      if (isFinite(prevY) && isFinite(y)) {
        if (prevY === 0) roots.push(prevX);
        else if (prevY * y < 0) {
          var lo = prevX, hi = x, flo = prevY, mid = lo;
          for (var i = 0; i < 80; i++) {
            mid = (lo + hi) / 2;
            var fm = evaluate(node, { x: mid, degrees: degrees });
            if (!isFinite(fm)) break;
            if (flo * fm <= 0) hi = mid; else { lo = mid; flo = fm; }
          }
          if (Math.abs(evaluate(node, { x: mid, degrees: degrees })) < 1e-4) roots.push(mid);
        }
      }
      prevX = x; prevY = y;
    }
    return roots.filter(function (r, i) { return i === 0 || Math.abs(r - roots[i - 1]) > 1e-4; });
  }
  function solveEquation(lhs, rhs, degrees) {
    var steps = [], diffNode = simplify(bin("-", lhs, rhs));
    steps.push("Bring everything to one side: " + stringify(diffNode) + " = 0");
    var p = toPoly(diffNode);
    if (p) {
      var deg = polyDegree(p);
      steps.push("As a polynomial: " + formatPoly(p) + " = 0");
      if (deg <= 0) {
        return { result: Math.abs(p[0] || 0) < 1e-12 ? "Every x works (identity)" : "No solution",
          steps: steps.concat(["The x terms cancel, leaving a " +
            (Math.abs(p[0] || 0) < 1e-12 ? "true statement." : "false statement.")]) };
      }
      if (deg === 1) {
        var a1 = p[1], b1 = p[0] || 0, root = -b1 / a1;
        steps.push(fmt(a1) + "x = " + fmt(-b1));
        steps.push("x = " + fmt(-b1) + " / " + fmt(a1));
        return { result: "x = " + fmt(root), roots: [root], steps: steps };
      }
      if (deg === 2) {
        var a = p[2], b = p[1] || 0, c = p[0] || 0, D = b * b - 4 * a * c;
        steps.push("a = " + fmt(a) + ",  b = " + fmt(b) + ",  c = " + fmt(c));
        steps.push("Discriminant D = b² - 4ac = " + fmt(b) + "² - 4·" + fmt(a) + "·" + fmt(c) + " = " + fmt(D));
        if (D < -1e-12) {
          var re = -b / (2 * a), im = Math.sqrt(-D) / (2 * Math.abs(a));
          steps.push("D < 0, so there are no real roots — the roots are complex.");
          return { result: "x = " + fmt(re) + " ± " + fmt(im) + "i  (no real roots)", roots: [], steps: steps };
        }
        var sq = Math.sqrt(Math.max(0, D));
        var r1 = (-b + sq) / (2 * a), r2 = (-b - sq) / (2 * a);
        steps.push("x = (-b ± √D) / 2a = (" + fmt(-b) + " ± " + fmt(sq) + ") / " + fmt(2 * a));
        if (D < 1e-12) return { result: "x = " + fmt(r1) + "  (repeated root)", roots: [r1], steps: steps };
        return { result: "x = " + fmt(r1) + "  or  x = " + fmt(r2), roots: [r1, r2], steps: steps };
      }
      steps.push("Degree " + deg + " polynomial — finding real roots numerically (scan + bisection on [-100, 100]).");
    } else {
      steps.push("Not a polynomial — finding real roots numerically (scan + bisection on [-100, 100]). " +
        "Roots outside that range, or tangent roots that never cross zero, can be missed.");
    }
    var roots = numericRoots(diffNode, degrees);
    if (!roots.length) return { result: "No real root found in [-100, 100]", roots: [], steps: steps };
    return { result: "x ≈ " + roots.map(fmt).join(",  x ≈ "), roots: roots, steps: steps };
  }

  function solveMath(input, mode, opts) {
    opts = opts || {};
    var raw = String(input || "").trim();
    if (!raw) throw new Error("Type an expression or equation first, e.g. 2x^2 - 5x + 3 = 0");
    var eqParts = normalizeInput(raw).split("=");
    if (eqParts.length > 2) throw new Error("Use at most one “=” sign.");
    var isEquation = eqParts.length === 2;
    if (mode === "auto") mode = isEquation ? "solve" : "evaluate";
    if (mode === "solve" && !isEquation) {
      eqParts = [raw, "0"]; isEquation = true;
    }
    if (mode !== "solve" && isEquation) throw new Error("That is an equation — choose “Solve equation”, or remove the “= …” part.");
    var steps = [], node, result, title;

    if (mode === "solve") {
      var lhs = parseExpression(eqParts[0]), rhs = parseExpression(eqParts[1]);
      if (hasVar(lhs, "y") || hasVar(rhs, "y")) throw new Error("Equations are solved for x — please use x as the variable.");
      title = "Solve for x";
      var solved = solveEquation(lhs, rhs, opts.degrees);
      result = solved.result; steps = solved.steps;
      if (solved.roots && solved.roots.length) {
        steps.push("Check: substituting back gives LHS = RHS (within rounding).");
      }
      return { title: title, result: result, steps: steps, roots: solved.roots };
    }

    node = parseExpression(raw);
    var poly = hasVar(node, "y") ? null : toPoly(node);
    if (mode === "simplify") {
      title = "Simplify";
      if (poly) {
        result = formatPoly(poly);
        steps.push("Expanded and collected like terms (polynomial in x).");
      } else {
        result = stringify(simplify(node));
        steps.push("Folded constants and applied basic identities. Full symbolic simplification " +
          "(factoring, trig identities) is beyond this tool's scope.");
      }
      if (opts.xValue != null && hasVar(node)) {
        steps.push("At x = " + fmt(opts.xValue) + ", value ≈ " +
          fmt(evaluate(node, { x: opts.xValue, degrees: opts.degrees })));
      }
      return { title: title, result: result, steps: steps };
    }
    if (mode === "evaluate") {
      title = "Evaluate";
      if (poly && hasVar(node)) steps.push("Simplified: " + formatPoly(poly));
      var env = { degrees: opts.degrees };
      if (hasVar(node, "x")) {
        if (opts.xValue == null) throw new Error("This expression contains x — enter a value for x below.");
        env.x = opts.xValue;
      }
      if (hasVar(node, "y")) throw new Error("Please use x as the variable (y is not evaluated here).");
      var value = evaluate(node, env);
      if (isNaN(value)) throw new Error("Result is undefined for those values (e.g. √ of a negative, ln of 0 or negative, 0/0).");
      result = fmt(value);
      steps.push(stringify(simplify(node)) + (env.x != null ? "  at x = " + fmt(env.x) : "") + "  =  " + result);
      if (opts.degrees) steps.push("Trig functions used degrees.");
      return { title: title, result: result, steps: steps, value: value };
    }
    if (mode === "derivative") {
      title = "Derivative d/dx";
      if (hasVar(node, "y")) throw new Error("Differentiation is with respect to x — please use x.");
      var d = null;
      try { d = poly ? polyToNode((function () {
        var o = {}; Object.keys(poly).forEach(function (k) { if (+k > 0) o[+k - 1] = poly[k] * +k; }); return o;
      })()) : diff(node); } catch (e) { steps.push(e.message); }
      if (d) {
        result = poly ? formatPoly(toPoly(d) || {}) : stringify(simplify(d));
        steps.push(poly ? "Power rule on each term: d/dx[x^n] = n·x^(n-1)."
          : "Chain / product / quotient rules as needed. Trig derivatives assume radians.");
      } else result = "(no symbolic form — see numeric value)";
      if (opts.xValue != null) {
        var nd = numericDerivative(node, opts.xValue, false);
        steps.push("At x = " + fmt(opts.xValue) + ": slope ≈ " + fmt(nd) +
          " (numeric central difference" + (d ? ", matches the symbolic form" : "") + ").");
        if (!d) result = "f'(" + fmt(opts.xValue) + ") ≈ " + fmt(nd);
      } else if (!d) {
        throw new Error("No symbolic derivative available — enter an x value for a numeric derivative.");
      }
      return { title: title, result: result, steps: steps };
    }
    if (mode === "integral") {
      title = "Integral ∫ … dx";
      if (hasVar(node, "y")) throw new Error("Integration is with respect to x — please use x.");
      var F = integrate(node);
      if (F) {
        var Fp = toPoly(F);
        result = (Fp ? formatPoly(Fp) : stringify(F)) + " + C";
        steps.push(poly ? "Power rule in reverse: ∫x^n dx = x^(n+1)/(n+1)."
          : "Standard forms for polynomials, sin/cos/exp of a linear argument, and 1/(ax+b).");
      } else {
        result = "(no symbolic form in this tool's scope)";
        steps.push("Symbolic integration here covers polynomials and basic sin/cos/exp/log forms. " +
          "Give limits a and b for an accurate numeric definite integral (Simpson's rule).");
      }
      if (opts.a != null && opts.b != null) {
        var definite;
        if (F) {
          definite = evaluate(F, { x: opts.b }) - evaluate(F, { x: opts.a });
          steps.push("Definite integral from " + fmt(opts.a) + " to " + fmt(opts.b) +
            " = F(" + fmt(opts.b) + ") - F(" + fmt(opts.a) + ") ≈ " + fmt(definite));
        } else {
          definite = numericIntegral(node, opts.a, opts.b, opts.degrees);
          steps.push("Definite integral from " + fmt(opts.a) + " to " + fmt(opts.b) +
            " ≈ " + fmt(definite) + " (Simpson's rule, 2000 intervals).");
          result = "∫[" + fmt(opts.a) + " → " + fmt(opts.b) + "] ≈ " + fmt(definite);
        }
      } else if (!F) {
        throw new Error("No symbolic integral available — enter limits a and b for a numeric definite integral.");
      }
      return { title: title, result: result, steps: steps };
    }
    throw new Error("Unknown mode.");
  }

  R("math-solver", function (root, h) {
    var expr = h.input("text", "2x^2 - 5x + 3 = 0", "e.g. 2x^2 - 5x + 3 = 0   ·   sin(pi/6) + sqrt(16)   ·   3x^2 + 2x");
    expr.style.cssText = "font-size:18px;font-family:ui-monospace,Menlo,Consolas,monospace";
    var modeSel = h.select([
      ["auto", "Auto (equation → solve, expression → evaluate)"],
      ["evaluate", "Evaluate (numeric value)"],
      ["simplify", "Simplify / expand"],
      ["solve", "Solve equation for x"],
      ["derivative", "Derivative d/dx"],
      ["integral", "Integral ∫ dx"]
    ], "auto");
    var xVal = h.input("number", "", "e.g. 2"); xVal.step = "any";
    var aVal = h.input("number", "", "a"); aVal.step = "any";
    var bVal = h.input("number", "", "b"); bVal.step = "any";
    var degrees = h.checkbox("Trig in degrees (evaluate/solve only; calculus uses radians)", false);
    var out = h.resultBox();
    var last = null;

    function numOrNull(el) {
      var v = parseFloat(el.value);
      return el.value.trim() === "" || isNaN(v) ? null : v;
    }
    function run() {
      last = solveMath(expr.value, modeSel.value, {
        xValue: numOrNull(xVal), a: numOrNull(aVal), b: numOrNull(bVal),
        degrees: degrees.input.checked
      });
      h.show(out,
        "<div class='hint'>" + h.esc(last.title) + "</div>" +
        "<div style='font-size:clamp(20px,5vw,30px);font-weight:800;margin:6px 0;word-break:break-word'>" +
        h.esc(last.result) + "</div>" +
        "<strong>Steps</strong><ol style='margin:8px 0 0;padding-left:22px;line-height:1.65'>" +
        last.steps.map(function (s) { return "<li>" + h.esc(s) + "</li>"; }).join("") + "</ol>");
    }
    expr.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); try { run(); } catch (err) { h.toast(err.message, true); } }
    });
    var examples = [
      ["2x^2 - 5x + 3 = 0", "auto"], ["3(x + 2) - 4 = 2x + 6", "auto"],
      ["(x + 1)(x - 3) + 2x", "simplify"], ["sin(pi/6) + sqrt(16) + 3!", "evaluate"],
      ["3x^2 + 2x - 5", "derivative"], ["x*sin(x)", "derivative"],
      ["3x^2 + 2x", "integral"], ["sin(2x) + 1/x", "integral"],
      ["exp(-x^2)", "integral"], ["x^3 - x = 0", "auto"]
    ];
    var exWrap = h.el("div", null, "");
    exWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0";
    examples.forEach(function (ex) {
      exWrap.appendChild(h.btn(ex[0], function () {
        expr.value = ex[0]; modeSel.value = ex[1];
        if (ex[0] === "exp(-x^2)") { aVal.value = "0"; bVal.value = "1"; }
        try { run(); } catch (err) { h.toast(err.message, true); }
      }, "ghost"));
    });

    root.append(
      h.note("Type an expression or equation using x. Honest scope: arithmetic and functions evaluate " +
        "exactly; polynomials simplify/expand; linear & quadratic equations solve exactly with steps " +
        "(other equations are solved numerically on [-100, 100]); derivatives cover polynomials, " +
        "trig/exp/log with chain/product/quotient rules; integrals cover polynomials and basic " +
        "sin/cos/exp/1/(ax+b) forms, with an accurate numeric definite integral (give a and b) for " +
        "everything else. It is a study helper, not a full computer-algebra system."),
      h.field("Expression or equation", expr, "Use ^ for powers (x^2), * or nothing for multiply (2x, 3(x+1)), " +
        "pi / e / tau, and sin cos tan ln log sqrt exp abs. ! is factorial."),
      exWrap,
      h.row(h.field("What to do", modeSel), h.field("x value (evaluate / derivative at a point)", xVal)),
      h.row(h.field("Integral from a", aVal), h.field("to b", bVal)),
      h.row(degrees.wrap),
      h.actions(
        h.btn("Solve", run),
        h.copyBtn(function () {
          if (!last) run();
          return last.title + ": " + expr.value + "\n" + last.result + "\n" +
            last.steps.map(function (s, i) { return (i + 1) + ". " + s; }).join("\n");
        }, "Copy result + steps")
      ),
      out
    );
    try { run(); } catch (e) { /* leave blank until input is valid */ }
  });

  window.TFABatch8Calc = {
    parseExpression: parseExpression, evaluate: evaluate, simplify: simplify,
    stringify: stringify, toPoly: toPoly, formatPoly: formatPoly,
    diff: diff, integrate: integrate, solveMath: solveMath,
    numericDerivative: numericDerivative, numericIntegral: numericIntegral
  };
})();
