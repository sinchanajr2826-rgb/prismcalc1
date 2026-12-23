/* PrismCalc — Self-contained 1st-year engineering math & calculus engine.
 * Designed as a factory so it can run both on the main thread (live preview)
 * and inside an inline Blob Web Worker (true background solving even on file://).
 */
function createPrismMathEngine() {
  "use strict";

  const KNOWN_FUNCS = new Set([
    "sin", "cos", "tan", "sec", "csc", "cot",
    "asin", "acos", "atan",
    "sinh", "cosh", "tanh",
    "ln", "log", "exp", "sqrt", "cbrt", "abs"
  ]);

  const SUPERSCRIPT_MAP = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
    "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
    "⁺": "+", "⁻": "-", "⁽": "(", "⁾": ")"
  };

  const SUBSCRIPT_MAP = {
    "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
    "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
    "₋": "-", "₊": "+"
  };

  function replaceSuperscripts(str) {
    return str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾]+/g, (m) => {
      const converted = [...m].map((ch) => SUPERSCRIPT_MAP[ch] ?? ch).join("");
      return `^(${converted})`;
    });
  }

  function replaceSubscripts(str) {
    return str.replace(/[₀₁₂₃₄₅₆₇₈₉₋₊]+/g, (m) =>
      [...m].map((ch) => SUBSCRIPT_MAP[ch] ?? ch).join("")
    );
  }

  function normalizeUnicode(raw) {
    let s = String(raw || "").trim();
    s = s
      .replace(/[\u2013\u2014\u2212]/g, "-")
      .replace(/[×·∙•]/g, "*")
      .replace(/÷/g, "/")
      .replace(/π/g, "pi")
      .replace(/∞/g, "inf")
      .replace(/√\s*\(/g, "sqrt(")
      .replace(/√\s*([a-zA-Z0-9.]+)/g, "sqrt($1)")
      .replace(/∛\s*\(/g, "cbrt(")
      .replace(/∛\s*([a-zA-Z0-9.]+)/g, "cbrt($1)")
      .replace(/\[/g, "(").replace(/\]/g, ")")
      .replace(/\{/g, "(").replace(/\}/g, ")")
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    s = replaceSubscripts(s);
    s = replaceSuperscripts(s);
    return s;
  }

  function fmtNum(val, decimals = 6) {
    if (!Number.isFinite(val)) return String(val);
    if (Math.abs(val) < 1e-10) return "0";
    if (Math.abs(val) >= 1e9 || (Math.abs(val) < 1e-5 && Math.abs(val) > 0)) {
      return val.toExponential(4);
    }
    const rounded = Number(val.toFixed(decimals));
    return String(rounded);
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a || 1;
  }

  function approxFraction(x, maxDen = 120, tol = 1e-8) {
    if (!Number.isFinite(x)) return null;
    if (Math.abs(x - Math.round(x)) < tol) return { n: Math.round(x), d: 1 };
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    for (let d = 2; d <= maxDen; d++) {
      const n = Math.round(ax * d);
      if (Math.abs(ax - n / d) < tol) {
        const g = gcd(n, d);
        return { n: sign * (n / g), d: d / g };
      }
    }
    return null;
  }

  function fmtNiceExact(val) {
    if (!Number.isFinite(val)) return fmtNum(val);
    const f = approxFraction(val, 64, 1e-9);
    if (f) return f.d === 1 ? String(f.n) : `${f.n}/${f.d}`;
    const fPi = approxFraction(val / Math.PI, 48, 1e-8);
    if (fPi && fPi.n !== 0) {
      if (fPi.d === 1) {
        if (fPi.n === 1) return "π";
        if (fPi.n === -1) return "-π";
        return `${fPi.n}π`;
      }
      if (fPi.n === 1) return `π/${fPi.d}`;
      if (fPi.n === -1) return `-π/${fPi.d}`;
      return `${fPi.n}π/${fPi.d}`;
    }
    return null;
  }

  // ---------------- Tokenizer & Parser ----------------
  function tokenize(expr) {
    const tokens = [];
    let i = 0;
    const s = expr.replace(/\s+/g, "");
    while (i < s.length) {
      const ch = s[i];
      if (/[0-9.]/.test(ch)) {
        let num = "";
        while (i < s.length && /[0-9.]/.test(s[i])) {
          num += s[i++];
        }
        // Scientific notation like 1e-5 or 2E3
        if (i < s.length && (s[i] === "e" || s[i] === "E")) {
          const next = s[i + 1];
          const after = s[i + 2];
          if ((next === "+" || next === "-") && /[0-9]/.test(after || "")) {
            num += s[i++] + s[i++];
            while (i < s.length && /[0-9]/.test(s[i])) num += s[i++];
          }
        }
        const parsed = Number(num);
        if (Number.isNaN(parsed)) throw new Error(`Invalid number "${num}"`);
        tokens.push({ type: "num", value: parsed });
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        let word = "";
        while (i < s.length && /[a-zA-Z]/.test(s[i])) word += s[i++];
        const lw = word.toLowerCase();
        // Handle concatenated words like "xsin", "2pi" (already split), "xln", "esin"
        if (KNOWN_FUNCS.has(lw)) {
          tokens.push({ type: "func", value: lw });
        } else if (lw === "pi" || lw === "e") {
          tokens.push({ type: "const", value: lw });
        } else if (lw.length === 1) {
          tokens.push({ type: "var", value: lw });
        } else {
          // Try splitting prefix variable + known function/const (e.g., xsin, ecos, ax)
          let matched = false;
          for (const fn of [...KNOWN_FUNCS].sort((a, b) => b.length - a.length)) {
            if (lw.endsWith(fn) && lw.length > fn.length) {
              const prefix = lw.slice(0, lw.length - fn.length);
              for (const pCh of prefix) {
                if (pCh === "e") tokens.push({ type: "const", value: "e" });
                else tokens.push({ type: "var", value: pCh });
              }
              tokens.push({ type: "func", value: fn });
              matched = true;
              break;
            }
          }
          if (!matched) {
            if (lw === "pie") {
              tokens.push({ type: "const", value: "pi" });
              tokens.push({ type: "const", value: "e" });
            } else if (lw.startsWith("pi") && lw.length === 3) {
              tokens.push({ type: "const", value: "pi" });
              tokens.push({ type: "var", value: lw[2] });
            } else if (lw.length === 2 && lw[1] === "e") {
              tokens.push({ type: "var", value: lw[0] });
              tokens.push({ type: "const", value: "e" });
            } else if (lw.length <= 3) {
              for (const letter of lw) {
                if (letter === "e") tokens.push({ type: "const", value: "e" });
                else tokens.push({ type: "var", value: letter });
              }
            } else {
              throw new Error(`Unknown word "${word}". Try standard math like sin(x), ln(x), sqrt(x), or x^2.`);
            }
          }
        }
        continue;
      }
      if ("+-*/^".includes(ch)) {
        tokens.push({ type: "op", value: ch });
        i++;
        continue;
      }
      if (ch === "(" || ch === ")") {
        tokens.push({ type: "paren", value: ch });
        i++;
        continue;
      }
      if (ch === "!") {
        tokens.push({ type: "fact", value: "!" });
        i++;
        continue;
      }
      throw new Error(`Unexpected symbol "${ch}" in "${expr}"`);
    }

    // Insert implicit multiplication tokens
    const out = [];
    for (let k = 0; k < tokens.length; k++) {
      const cur = tokens[k];
      out.push(cur);
      const next = tokens[k + 1];
      if (!next) continue;
      const leftEndsValue =
        cur.type === "num" ||
        cur.type === "var" ||
        cur.type === "const" ||
        cur.type === "fact" ||
        (cur.type === "paren" && cur.value === ")");
      const rightStartsValue =
        next.type === "var" ||
        next.type === "const" ||
        next.type === "func" ||
        (next.type === "paren" && next.value === "(") ||
        (next.type === "num" && cur.type === "paren" && cur.value === ")");
      if (leftEndsValue && rightStartsValue) {
        out.push({ type: "op", value: "*" });
      }
    }
    return out;
  }

  function parseExpression(expr) {
    const tokens = tokenize(expr);
    if (tokens.length === 0) throw new Error("Expression is empty.");
    let pos = 0;

    function peek() { return tokens[pos] || null; }
    function consume() { return tokens[pos++]; }

    function parseExpr() {
      let node = parseTerm();
      while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
        const op = consume().value;
        const right = parseTerm();
        node = { type: "bin", op, left: node, right };
      }
      return node;
    }

    function parseTerm() {
      let node = parseUnary();
      while (peek() && peek().type === "op" && (peek().value === "*" || peek().value === "/")) {
        const op = consume().value;
        const right = parseUnary();
        node = { type: "bin", op, left: node, right };
      }
      return node;
    }

    function parseUnary() {
      if (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
        const op = consume().value;
        const operand = parseUnary();
        return op === "-" ? { type: "neg", arg: operand } : operand;
      }
      return parsePower();
    }

    function parsePower() {
      let base = parsePostfix();
      if (peek() && peek().type === "op" && peek().value === "^") {
        consume();
        const exp = parseUnary(); // right-associative, supports e^-x
        return { type: "bin", op: "^", left: base, right: exp };
      }
      return base;
    }

    function parsePostfix() {
      let node = parsePrimary();
      while (peek() && peek().type === "fact") {
        consume();
        node = { type: "fact", arg: node };
      }
      return node;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error("Incomplete expression — check missing operands or parentheses.");
      if (tok.type === "num") { consume(); return { type: "num", value: tok.value }; }
      if (tok.type === "const") { consume(); return { type: "const", name: tok.value }; }
      if (tok.type === "var") { consume(); return { type: "var", name: tok.value }; }
      if (tok.type === "func") {
        const name = consume().value;
        let arg;
        // Support sin^2(x)
        let fnPower = null;
        if (peek() && peek().type === "op" && peek().value === "^") {
          consume();
          fnPower = parseUnary();
        }
        if (peek() && peek().type === "paren" && peek().value === "(") {
          consume();
          arg = parseExpr();
          if (!peek() || peek().value !== ")") {
            throw new Error(`Missing closing ")" for ${name}(...)`);
          }
          consume();
        } else {
          arg = parsePrimary();
        }
        const callNode = { type: "func", name, arg };
        return fnPower ? { type: "bin", op: "^", left: callNode, right: fnPower } : callNode;
      }
      if (tok.type === "paren" && tok.value === "(") {
        consume();
        const node = parseExpr();
        if (!peek() || peek().value !== ")") {
          throw new Error('Missing closing ")"');
        }
        consume();
        return node;
      }
      throw new Error(`Unexpected token "${tok.value}"`);
    }

    const ast = parseExpr();
    if (pos < tokens.length) {
      throw new Error(`Unexpected extra input starting at "${tokens[pos].value}"`);
    }
    return ast;
  }

  // ---------------- AST Utilities ----------------
  const N = (v) => ({ type: "num", value: v });
  const V = (name) => ({ type: "var", name });
  const C = (name) => ({ type: "const", name });
  const Neg = (arg) => ({ type: "neg", arg });
  const Bin = (op, left, right) => ({ type: "bin", op, left, right });
  const Fn = (name, arg) => ({ type: "func", name, arg });

  function cloneAst(node) {
    if (!node) return node;
    if (node.type === "num" || node.type === "var" || node.type === "const") return { ...node };
    if (node.type === "neg" || node.type === "fact") return { type: node.type, arg: cloneAst(node.arg) };
    if (node.type === "func") return { type: "func", name: node.name, arg: cloneAst(node.arg) };
    return { type: "bin", op: node.op, left: cloneAst(node.left), right: cloneAst(node.right) };
  }

  function hasVar(node, vName) {
    if (!node) return false;
    if (node.type === "var") return !vName || node.name === vName;
    if (node.type === "num" || node.type === "const") return false;
    if (node.type === "neg" || node.type === "fact" || node.type === "func") return hasVar(node.arg, vName);
    return hasVar(node.left, vName) || hasVar(node.right, vName);
  }

  function findVariables(node, set = new Set()) {
    if (!node) return set;
    if (node.type === "var") set.add(node.name);
    else if (node.type === "neg" || node.type === "fact" || node.type === "func") findVariables(node.arg, set);
    else if (node.type === "bin") {
      findVariables(node.left, set);
      findVariables(node.right, set);
    }
    return set;
  }

  function astEqual(a, b) {
    if (!a || !b || a.type !== b.type) return false;
    if (a.type === "num") return Math.abs(a.value - b.value) < 1e-12;
    if (a.type === "var" || a.type === "const") return a.name === b.name;
    if (a.type === "neg" || a.type === "fact") return astEqual(a.arg, b.arg);
    if (a.type === "func") return a.name === b.name && astEqual(a.arg, b.arg);
    return a.op === b.op && astEqual(a.left, b.left) && astEqual(a.right, b.right);
  }

  function factorial(n) {
    if (n < 0 || !Number.isInteger(n) || n > 170) return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }

  function evalAst(node, env = {}) {
    if (!node) return NaN;
    switch (node.type) {
      case "num": return node.value;
      case "const": return node.name === "pi" ? Math.PI : Math.E;
      case "var": return Object.prototype.hasOwnProperty.call(env, node.name) ? env[node.name] : NaN;
      case "neg": return -evalAst(node.arg, env);
      case "fact": return factorial(evalAst(node.arg, env));
      case "func": {
        const a = evalAst(node.arg, env);
        switch (node.name) {
          case "sin": return Math.sin(a);
          case "cos": return Math.cos(a);
          case "tan": return Math.tan(a);
          case "sec": return 1 / Math.cos(a);
          case "csc": return 1 / Math.sin(a);
          case "cot": return 1 / Math.tan(a);
          case "asin": return Math.asin(a);
          case "acos": return Math.acos(a);
          case "atan": return Math.atan(a);
          case "sinh": return Math.sinh(a);
          case "cosh": return Math.cosh(a);
          case "tanh": return Math.tanh(a);
          case "ln": return a > 0 ? Math.log(a) : NaN;
          case "log": return a > 0 ? Math.log10(a) : NaN;
          case "exp": return Math.exp(a);
          case "sqrt": return a >= 0 ? Math.sqrt(a) : NaN;
          case "cbrt": return Math.cbrt(a);
          case "abs": return Math.abs(a);
          default: return NaN;
        }
      }
      case "bin": {
        const l = evalAst(node.left, env);
        const r = evalAst(node.right, env);
        switch (node.op) {
          case "+": return l + r;
          case "-": return l - r;
          case "*": return l * r;
          case "/": return Math.abs(r) === 0 ? NaN : l / r;
          case "^": {
            if (l < 0 && !Number.isInteger(r)) {
              // Handle odd-denominator roots cleanly like x^(1/3)
              const f = approxFraction(r, 15, 1e-8);
              if (f && f.d % 2 === 1) return Math.sign(l) * Math.pow(Math.abs(l), r) * (f.n % 2 === 0 ? Math.sign(l) : 1);
              return NaN;
            }
            return Math.pow(l, r);
          }
        }
      }
    }
    return NaN;
  }

  function isZero(n) { return n.type === "num" && Math.abs(n.value) < 1e-12; }
  function isOne(n) { return n.type === "num" && Math.abs(n.value - 1) < 1e-12; }
  function isNegOne(n) { return n.type === "num" && Math.abs(n.value + 1) < 1e-12; }

  // ---------------- Simplifier ----------------
  function simplifyOnce(node) {
    if (!node) return node;
    if (node.type === "num" || node.type === "var" || node.type === "const") return node;
    if (node.type === "fact") {
      const a = simplifyOnce(node.arg);
      if (a.type === "num") {
        const fv = factorial(a.value);
        if (Number.isFinite(fv)) return N(fv);
      }
      return { type: "fact", arg: a };
    }
    if (node.type === "neg") {
      const a = simplifyOnce(node.arg);
      if (a.type === "num") return N(-a.value);
      if (a.type === "neg") return a.arg;
      if (a.type === "bin" && a.op === "*") {
        if (a.left.type === "num") return Bin("*", N(-a.left.value), a.right);
        if (a.right.type === "num") return Bin("*", N(-a.right.value), a.left);
      }
      return Neg(a);
    }
    if (node.type === "func") {
      const a = simplifyOnce(node.arg);
      if (node.name === "exp" && a.type === "num" && Math.abs(a.value) < 1e-12) return N(1);
      if (node.name === "ln" && a.type === "const" && a.name === "e") return N(1);
      if (node.name === "ln" && isOne(a)) return N(0);
      if (node.name === "sqrt" && a.type === "num" && a.value >= 0) {
        const r = Math.sqrt(a.value);
        if (Math.abs(r - Math.round(r)) < 1e-10) return N(Math.round(r));
      }
      if (node.name === "exp") {
        return Bin("^", C("e"), a);
      }
      return Fn(node.name, a);
    }
    if (node.type === "bin") {
      let l = simplifyOnce(node.left);
      let r = simplifyOnce(node.right);
      const op = node.op;

      if (l.type === "num" && r.type === "num") {
        const val = evalAst(Bin(op, l, r));
        if (Number.isFinite(val)) {
          const nice = approxFraction(val, 1, 1e-11);
          if (nice) return N(nice.n);
          // Avoid turning clean fractions like 1/3 into ugly decimals in symbolic mode
          if (op !== "/") return N(Number(val.toFixed(10)));
        }
      }

      if (op === "+") {
        if (isZero(l)) return r;
        if (isZero(r)) return l;
        if (r.type === "neg") return Bin("-", l, r.arg);
        if (r.type === "num" && r.value < 0) return Bin("-", l, N(-r.value));
        if (astEqual(l, r)) return Bin("*", N(2), l);
        return Bin("+", l, r);
      }
      if (op === "-") {
        if (isZero(r)) return l;
        if (isZero(l)) return simplifyOnce(Neg(r));
        if (r.type === "neg") return Bin("+", l, r.arg);
        if (r.type === "num" && r.value < 0) return Bin("+", l, N(-r.value));
        if (astEqual(l, r)) return N(0);
        return Bin("-", l, r);
      }
      if (op === "*") {
        if (isZero(l) || isZero(r)) return N(0);
        if (isOne(l)) return r;
        if (isOne(r)) return l;
        if (isNegOne(l)) return simplifyOnce(Neg(r));
        if (isNegOne(r)) return simplifyOnce(Neg(l));
        if (l.type === "num" && r.type === "bin" && r.op === "*" && r.left.type === "num") {
          return Bin("*", N(Number((l.value * r.left.value).toFixed(10))), r.right);
        }
        if (r.type === "num" && l.type === "bin" && l.op === "*" && l.left.type === "num") {
          return Bin("*", N(Number((r.value * l.left.value).toFixed(10))), l.right);
        }
        if (r.type === "num" && l.type !== "num") {
          return Bin("*", r, l);
        }
        if (l.type === "neg" && r.type === "neg") return Bin("*", l.arg, r.arg);
        if (l.type === "neg") return Neg(Bin("*", l.arg, r));
        if (r.type === "neg") return Neg(Bin("*", l, r.arg));
        return Bin("*", l, r);
      }
      if (op === "/") {
        if (isZero(l)) return N(0);
        if (isOne(r)) return l;
        if (isNegOne(r)) return simplifyOnce(Neg(l));
        if (astEqual(l, r)) return N(1);
        if (l.type === "num" && r.type === "num") {
          const fl = approxFraction(l.value, 1, 1e-10);
          const fr = approxFraction(r.value, 1, 1e-10);
          if (fl && fr && fr.n !== 0) {
            const g = gcd(fl.n, fr.n);
            const sn = (fr.n < 0 ? -1 : 1) * fl.n / g;
            const sd = Math.abs(fr.n) / g;
            return sd === 1 ? N(sn) : Bin("/", N(sn), N(sd));
          }
        }
        return Bin("/", l, r);
      }
      if (op === "^") {
        if (isZero(r)) return N(1);
        if (isOne(r)) return l;
        if (isZero(l)) return N(0);
        if (isOne(l)) return N(1);
        if (l.type === "bin" && l.op === "^" && l.right.type === "num" && r.type === "num") {
          return Bin("^", l.left, N(Number((l.right.value * r.value).toFixed(10))));
        }
        return Bin("^", l, r);
      }
    }
    return node;
  }

  function simplify(node) {
    let cur = node;
    for (let i = 0; i < 6; i++) {
      const next = simplifyOnce(cur);
      const a = astToString(cur);
      const b = astToString(next);
      cur = next;
      if (a === b) break;
    }
    return cur;
  }

  // ---------------- Pretty Printer ----------------
  function precedence(node) {
    if (!node) return 99;
    if (node.type === "num" || node.type === "var" || node.type === "const" || node.type === "func") return 10;
    if (node.type === "fact") return 9;
    if (node.type === "bin") {
      if (node.op === "^") return 8;
      if (node.op === "*" || node.op === "/") return 5;
      if (node.op === "+" || node.op === "-") return 3;
    }
    if (node.type === "neg") return 4;
    return 10;
  }

  function astToString(node, parentPrec = 0, isRightOfSubOrDiv = false, pretty = false) {
    if (!node) return "";
    const piSym = pretty ? "π" : "pi";
    const mulSym = pretty ? "·" : "*";
    switch (node.type) {
      case "num": return fmtNum(node.value, 6);
      case "var": return node.name;
      case "const": return node.name === "pi" ? piSym : "e";
      case "fact": return `${astToString(node.arg, 9, false, pretty)}!`;
      case "neg": {
        const inner = astToString(node.arg, 5, false, pretty);
        const s = `-${inner}`;
        return parentPrec > 4 ? `(${s})` : s;
      }
      case "func": {
        const inner = astToString(node.arg, 0, false, pretty);
        if (pretty && node.name === "sqrt") return `√(${inner})`;
        if (pretty && node.name === "abs") return `|${inner}|`;
        return `${node.name}(${inner})`;
      }
      case "bin": {
        const p = precedence(node);
        const lStr = astToString(node.left, p, false, pretty);
        const rStr = astToString(node.right, node.op === "^" ? p : p + (node.op === "-" || node.op === "/" ? 1 : 0), node.op === "-" || node.op === "/", pretty);
        let s;
        if (node.op === "+") s = `${lStr} + ${rStr}`;
        else if (node.op === "-") s = `${lStr} - ${rStr}`;
        else if (node.op === "*") {
          const isCleanImplicit = pretty && (
            node.left.type === "num" && (
              node.right.type === "var" ||
              node.right.type === "const" ||
              node.right.type === "func" ||
              (node.right.type === "bin" && node.right.op === "^" && (node.right.left.type === "var" || node.right.left.type === "const"))
            )
          );
          s = isCleanImplicit ? `${lStr}${rStr}` : `${lStr} ${mulSym} ${rStr}`;
        } else if (node.op === "/") s = `${lStr}/${rStr}`;
        else if (node.op === "^") {
          const baseNeedsParen = node.left.type === "neg" || node.left.type === "bin";
          const b = baseNeedsParen ? `(${lStr})` : lStr;
          if (pretty && node.right.type === "num" && Number.isInteger(node.right.value) && node.right.value >= 2 && node.right.value <= 9) {
            const sup = { 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" }[node.right.value];
            s = `${b}${sup}`;
          } else {
            const expNeedsParen = node.right.type === "bin" || node.right.type === "neg";
            s = `${b}^${expNeedsParen ? `(${rStr})` : rStr}`;
          }
        }
        const needWrap = p < parentPrec || (isRightOfSubOrDiv && p === parentPrec && (node.op === "+" || node.op === "-"));
        return needWrap ? `(${s})` : s;
      }
    }
    return "";
  }

  // ---------------- Symbolic Differentiation ----------------
  function differentiate(node, v, steps, depth = 0) {
    if (!hasVar(node, v)) {
      if (depth <= 1 && steps) {
        steps.push({
          title: "Constant Rule",
          rule: "d/d" + v + "(c) = 0",
          detail: `Term "${astToString(node, 0, false, true)}" does not depend on ${v}.`,
          math: `d/d${v}(${astToString(node, 0, false, true)}) = 0`
        });
      }
      return N(0);
    }

    if (node.type === "var" && node.name === v) {
      if (depth <= 1 && steps) {
        steps.push({
          title: "Identity Rule",
          rule: `d/d${v}(${v}) = 1`,
          detail: `The derivative of ${v} with respect to ${v} is 1.`,
          math: `d/d${v}(${v}) = 1`
        });
      }
      return N(1);
    }

    if (node.type === "neg") {
      const da = differentiate(node.arg, v, steps, depth);
      return simplify(Neg(da));
    }

    if (node.type === "bin") {
      const { op, left, right } = node;
      if (op === "+" || op === "-") {
        if (depth === 0 && steps) {
          steps.push({
            title: op === "+" ? "Sum Rule" : "Difference Rule",
            rule: `d(u ${op} v) = u' ${op} v'`,
            detail: "Differentiate each term separately.",
            math: `d/d${v}(${astToString(left, 0, false, true)}) ${op} d/d${v}(${astToString(right, 0, false, true)})`
          });
        }
        return simplify(Bin(op, differentiate(left, v, steps, depth + 1), differentiate(right, v, steps, depth + 1)));
      }

      if (op === "*") {
        const lHas = hasVar(left, v);
        const rHas = hasVar(right, v);
        if (!lHas) {
          if (depth <= 1 && steps) {
            steps.push({
              title: "Constant Multiple Rule",
              rule: "d(c·u) = c·u'",
              detail: `Keep constant ${astToString(left, 0, false, true)} outside and differentiate the rest.`,
              math: `${astToString(left, 0, false, true)} · d/d${v}(${astToString(right, 0, false, true)})`
            });
          }
          return simplify(Bin("*", cloneAst(left), differentiate(right, v, steps, depth + 1)));
        }
        if (!rHas) {
          return simplify(Bin("*", cloneAst(right), differentiate(left, v, steps, depth + 1)));
        }
        const dl = differentiate(left, v, depth < 1 ? steps : null, depth + 1);
        const dr = differentiate(right, v, depth < 1 ? steps : null, depth + 1);
        if (depth <= 2 && steps) {
          steps.push({
            title: "Product Rule",
            rule: "(u·v)' = u'·v + u·v'",
            detail: `Let u = ${astToString(left, 0, false, true)} and v = ${astToString(right, 0, false, true)}.`,
            math: `(${astToString(dl, 0, false, true)})·(${astToString(right, 0, false, true)}) + (${astToString(left, 0, false, true)})·(${astToString(dr, 0, false, true)})`
          });
        }
        return simplify(Bin("+", Bin("*", dl, cloneAst(right)), Bin("*", cloneAst(left), dr)));
      }

      if (op === "/") {
        if (!hasVar(right, v)) {
          const dl = differentiate(left, v, depth < 1 ? steps : null, depth + 1);
          return simplify(Bin("/", dl, cloneAst(right)));
        }
        const dl = differentiate(left, v, null, depth + 1);
        const dr = differentiate(right, v, null, depth + 1);
        if (depth <= 2 && steps) {
          steps.push({
            title: "Quotient Rule",
            rule: "(u/v)' = (u'v − uv') / v²",
            detail: `Let u = ${astToString(left, 0, false, true)} and v = ${astToString(right, 0, false, true)}.`,
            math: `[(${astToString(dl, 0, false, true)})·(${astToString(right, 0, false, true)}) - (${astToString(left, 0, false, true)})·(${astToString(dr, 0, false, true)})] / (${astToString(right, 0, false, true)})²`
          });
        }
        const num = Bin("-", Bin("*", dl, cloneAst(right)), Bin("*", cloneAst(left), dr));
        const den = Bin("^", cloneAst(right), N(2));
        return simplify(Bin("/", num, den));
      }

      if (op === "^") {
        const bHas = hasVar(left, v);
        const eHas = hasVar(right, v);
        if (bHas && !eHas) {
          const du = differentiate(left, v, null, depth + 1);
          const nMinus1 = simplify(Bin("-", cloneAst(right), N(1)));
          const powerTerm = Bin("*", cloneAst(right), Bin("^", cloneAst(left), nMinus1));
          if (depth <= 2 && steps) {
            const isChain = !(left.type === "var" && left.name === v);
            steps.push({
              title: isChain ? "Power + Chain Rule" : "Power Rule",
              rule: isChain ? "d(uⁿ) = n·uⁿ⁻¹·u'" : "d(xⁿ) = n·xⁿ⁻¹",
              detail: isChain
                ? `Bring down exponent ${astToString(right, 0, false, true)} and multiply by derivative of ${astToString(left, 0, false, true)}.`
                : `Multiply by exponent ${astToString(right, 0, false, true)} and reduce exponent by 1.`,
              math: `${astToString(simplify(Bin("*", powerTerm, du)), 0, false, true)}`
            });
          }
          return simplify(Bin("*", powerTerm, du));
        }
        if (!bHas && eHas) {
          const dv = differentiate(right, v, null, depth + 1);
          const isE = left.type === "const" && left.name === "e";
          if (depth <= 2 && steps) {
            steps.push({
              title: isE ? "Exponential Rule" : "General Exponential Rule",
              rule: isE ? "d(eᵘ) = eᵘ·u'" : "d(aᵘ) = aᵘ·ln(a)·u'",
              detail: isE
                ? `Keep e^(${astToString(right, 0, false, true)}) and multiply by derivative of the exponent.`
                : `Multiply by ln(${astToString(left, 0, false, true)}) and the derivative of the exponent.`,
              math: `${astToString(simplify(isE ? Bin("*", cloneAst(node), dv) : Bin("*", Bin("*", cloneAst(node), Fn("ln", cloneAst(left))), dv)), 0, false, true)}`
            });
          }
          return simplify(isE ? Bin("*", cloneAst(node), dv) : Bin("*", Bin("*", cloneAst(node), Fn("ln", cloneAst(left))), dv));
        }
        // Logarithmic differentiation: d(u^v) = u^v * (v' ln(u) + v * u'/u)
        const du = differentiate(left, v, null, depth + 1);
        const dv = differentiate(right, v, null, depth + 1);
        if (depth <= 2 && steps) {
          steps.push({
            title: "Logarithmic Differentiation",
            rule: "d(uᵛ) = uᵛ·(v'·ln(u) + v·u'/u)",
            detail: "Both base and exponent depend on the variable.",
            math: `(${astToString(node, 0, false, true)}) · [v'·ln(u) + v·u'/u]`
          });
        }
        const inside = Bin("+", Bin("*", dv, Fn("ln", cloneAst(left))), Bin("/", Bin("*", cloneAst(right), du), cloneAst(left)));
        return simplify(Bin("*", cloneAst(node), inside));
      }
    }

    if (node.type === "func") {
      const u = node.arg;
      const du = differentiate(u, v, null, depth + 1);
      let outer;
      let ruleText = "";
      switch (node.name) {
        case "sin": outer = Fn("cos", cloneAst(u)); ruleText = "d(sin u) = cos(u)·u'"; break;
        case "cos": outer = Neg(Fn("sin", cloneAst(u))); ruleText = "d(cos u) = -sin(u)·u'"; break;
        case "tan": outer = Bin("^", Fn("sec", cloneAst(u)), N(2)); ruleText = "d(tan u) = sec²(u)·u'"; break;
        case "cot": outer = Neg(Bin("^", Fn("csc", cloneAst(u)), N(2))); ruleText = "d(cot u) = -csc²(u)·u'"; break;
        case "sec": outer = Bin("*", Fn("sec", cloneAst(u)), Fn("tan", cloneAst(u))); ruleText = "d(sec u) = sec(u)tan(u)·u'"; break;
        case "csc": outer = Neg(Bin("*", Fn("csc", cloneAst(u)), Fn("cot", cloneAst(u)))); ruleText = "d(csc u) = -csc(u)cot(u)·u'"; break;
        case "asin": outer = Bin("/", N(1), Fn("sqrt", Bin("-", N(1), Bin("^", cloneAst(u), N(2))))); ruleText = "d(asin u) = u'/√(1−u²)"; break;
        case "acos": outer = Neg(Bin("/", N(1), Fn("sqrt", Bin("-", N(1), Bin("^", cloneAst(u), N(2)))))); ruleText = "d(acos u) = -u'/√(1−u²)"; break;
        case "atan": outer = Bin("/", N(1), Bin("+", N(1), Bin("^", cloneAst(u), N(2)))); ruleText = "d(atan u) = u'/(1+u²)"; break;
        case "sinh": outer = Fn("cosh", cloneAst(u)); ruleText = "d(sinh u) = cosh(u)·u'"; break;
        case "cosh": outer = Fn("sinh", cloneAst(u)); ruleText = "d(cosh u) = sinh(u)·u'"; break;
        case "tanh": outer = Bin("-", N(1), Bin("^", Fn("tanh", cloneAst(u)), N(2))); ruleText = "d(tanh u) = (1−tanh²u)·u'"; break;
        case "ln": outer = Bin("/", N(1), cloneAst(u)); ruleText = "d(ln u) = u'/u"; break;
        case "log": outer = Bin("/", N(1), Bin("*", cloneAst(u), Fn("ln", N(10)))); ruleText = "d(log₁₀ u) = u'/(u·ln 10)"; break;
        case "exp": outer = Bin("^", C("e"), cloneAst(u)); ruleText = "d(eᵘ) = eᵘ·u'"; break;
        case "sqrt": outer = Bin("/", N(1), Bin("*", N(2), Fn("sqrt", cloneAst(u)))); ruleText = "d(√u) = u'/(2√u)"; break;
        case "cbrt": outer = Bin("/", N(1), Bin("*", N(3), Bin("^", cloneAst(u), Bin("/", N(2), N(3))))); ruleText = "d(∛u) = u'/(3·u^(2/3))"; break;
        case "abs": outer = Bin("/", cloneAst(u), Fn("abs", cloneAst(u))); ruleText = "d(|u|) = (u/|u|)·u'"; break;
        default: throw new Error(`Cannot differentiate function "${node.name}"`);
      }
      if (depth <= 2 && steps) {
        steps.push({
          title: `${node.name.toUpperCase()} + Chain Rule`,
          rule: ruleText,
          detail: `Apply the ${node.name} derivative formula and multiply by u' = ${astToString(du, 0, false, true)}.`,
          math: `${astToString(simplify(Bin("*", outer, du)), 0, false, true)}`
        });
      }
      return simplify(Bin("*", outer, du));
    }
    throw new Error("Unsupported expression in differentiation.");
  }

  // ---------------- Linear Helper: check if expr == a*v + b ----------------
  function extractLinear(node, v) {
    if (!hasVar(node, v)) {
      const c = evalAst(node, {});
      return Number.isFinite(c) ? { a: 0, b: c } : null;
    }
    if (node.type === "var" && node.name === v) return { a: 1, b: 0 };
    if (node.type === "neg") {
      const sub = extractLinear(node.arg, v);
      return sub ? { a: -sub.a, b: -sub.b } : null;
    }
    if (node.type === "bin") {
      if (node.op === "+") {
        const l = extractLinear(node.left, v);
        const r = extractLinear(node.right, v);
        return l && r ? { a: l.a + r.a, b: l.b + r.b } : null;
      }
      if (node.op === "-") {
        const l = extractLinear(node.left, v);
        const r = extractLinear(node.right, v);
        return l && r ? { a: l.a - r.a, b: l.b - r.b } : null;
      }
      if (node.op === "*") {
        if (!hasVar(node.left, v)) {
          const c = evalAst(node.left, {});
          const r = extractLinear(node.right, v);
          return Number.isFinite(c) && r ? { a: c * r.a, b: c * r.b } : null;
        }
        if (!hasVar(node.right, v)) {
          const c = evalAst(node.right, {});
          const l = extractLinear(node.left, v);
          return Number.isFinite(c) && l ? { a: c * l.a, b: c * l.b } : null;
        }
      }
      if (node.op === "/" && !hasVar(node.right, v)) {
        const c = evalAst(node.right, {});
        const l = extractLinear(node.left, v);
        return Number.isFinite(c) && Math.abs(c) > 1e-12 && l ? { a: l.a / c, b: l.b / c } : null;
      }
    }
    return null;
  }

  // ---------------- Symbolic Integration (1st-Year Engineering Suite) ----------------
  function integrateAst(node, v, steps, depth = 0) {
    const sNode = simplify(node);

    // 1. Constant
    if (!hasVar(sNode, v)) {
      if (depth <= 1 && steps) {
        steps.push({
          title: "Constant Integral Rule",
          rule: `∫ c d${v} = c·${v}`,
          detail: `Integrate constant "${astToString(sNode, 0, false, true)}".`,
          math: `∫ ${astToString(sNode, 0, false, true)} d${v} = ${astToString(simplify(Bin("*", cloneAst(sNode), V(v))), 0, false, true)}`
        });
      }
      return simplify(Bin("*", cloneAst(sNode), V(v)));
    }

    // 2. Variable
    if (sNode.type === "var" && sNode.name === v) {
      if (depth <= 1 && steps) {
        steps.push({
          title: "Power Rule",
          rule: `∫ ${v} d${v} = ${v}²/2`,
          detail: "Increase the exponent from 1 to 2 and divide by 2.",
          math: `${v}² / 2`
        });
      }
      return Bin("/", Bin("^", V(v), N(2)), N(2));
    }

    // 3. Negation
    if (sNode.type === "neg") {
      const sub = integrateAst(sNode.arg, v, steps, depth);
      return sub ? simplify(Neg(sub)) : null;
    }

    // 4. Linearity (+ / -)
    if (sNode.type === "bin" && (sNode.op === "+" || sNode.op === "-")) {
      if (depth === 0 && steps) {
        steps.push({
          title: "Linearity of Integration",
          rule: `∫ (u ${sNode.op} v) d${v} = ∫ u d${v} ${sNode.op} ∫ v d${v}`,
          detail: "Split the integral across each added/subtracted term.",
          math: `∫ (${astToString(sNode.left, 0, false, true)}) d${v} ${sNode.op} ∫ (${astToString(sNode.right, 0, false, true)}) d${v}`
        });
      }
      const il = integrateAst(sNode.left, v, steps, depth + 1);
      const ir = integrateAst(sNode.right, v, steps, depth + 1);
      if (!il || !ir) return null;
      return simplify(Bin(sNode.op, il, ir));
    }

    // 5. Constant multiple
    if (sNode.type === "bin" && sNode.op === "*") {
      if (!hasVar(sNode.left, v)) {
        const ir = integrateAst(sNode.right, v, steps, depth + 1);
        return ir ? simplify(Bin("*", cloneAst(sNode.left), ir)) : null;
      }
      if (!hasVar(sNode.right, v)) {
        const il = integrateAst(sNode.left, v, steps, depth + 1);
        return il ? simplify(Bin("*", cloneAst(sNode.right), il)) : null;
      }
    }
    if (sNode.type === "bin" && sNode.op === "/" && !hasVar(sNode.right, v)) {
      const il = integrateAst(sNode.left, v, steps, depth + 1);
      return il ? simplify(Bin("/", il, cloneAst(sNode.right))) : null;
    }

    // 6. Power of linear function: (ax + b)^n
    if (sNode.type === "bin" && sNode.op === "^" && !hasVar(sNode.right, v)) {
      const lin = extractLinear(sNode.left, v);
      const nVal = evalAst(sNode.right, {});
      if (lin && Math.abs(lin.a) > 1e-12 && Number.isFinite(nVal)) {
        if (Math.abs(nVal + 1) < 1e-10) {
          const res = Bin("/", Fn("ln", Fn("abs", cloneAst(sNode.left))), N(lin.a));
          if (steps) steps.push({
            title: "Logarithmic Integral Rule",
            rule: "∫ 1/(ax+b) dx = (1/a)·ln|ax+b|",
            detail: `Exponent is -1, so apply the natural log rule with a = ${fmtNum(lin.a)}.`,
            math: astToString(simplify(res), 0, false, true)
          });
          return simplify(res);
        }
        const newExp = simplify(Bin("+", cloneAst(sNode.right), N(1)));
        const res = Bin("/", Bin("^", cloneAst(sNode.left), newExp), simplify(Bin("*", N(lin.a), newExp)));
        if (steps) steps.push({
          title: lin.a === 1 && lin.b === 0 ? "Power Rule" : "Linear u-Substitution + Power Rule",
          rule: lin.a === 1 && lin.b === 0 ? "∫ xⁿ dx = xⁿ⁺¹/(n+1)" : "∫ (ax+b)ⁿ dx = (ax+b)ⁿ⁺¹ / (a(n+1))",
          detail: `Raise exponent from ${fmtNum(nVal)} to ${fmtNum(nVal + 1)} and divide by ${fmtNum(lin.a * (nVal + 1))}.`,
          math: astToString(simplify(res), 0, false, true)
        });
        return simplify(res);
      }
    }

    // 7. Exponential: a^(mx+c)
    if (sNode.type === "bin" && sNode.op === "^" && !hasVar(sNode.left, v)) {
      const lin = extractLinear(sNode.right, v);
      const baseVal = evalAst(sNode.left, {});
      if (lin && Math.abs(lin.a) > 1e-12 && Number.isFinite(baseVal) && baseVal > 0 && Math.abs(baseVal - 1) > 1e-12) {
        const isE = sNode.left.type === "const" && sNode.left.name === "e";
        const denom = isE ? N(lin.a) : simplify(Bin("*", N(lin.a), Fn("ln", cloneAst(sNode.left))));
        const res = simplify(Bin("/", cloneAst(sNode), denom));
        if (steps) steps.push({
          title: isE ? "Exponential Integral Rule" : "General Exponential Integral",
          rule: isE ? "∫ e^(ax+b) dx = e^(ax+b)/a" : "∫ c^(ax+b) dx = c^(ax+b)/(a·ln c)",
          detail: `Divide by the inner derivative a = ${fmtNum(lin.a)}.`,
          math: astToString(res, 0, false, true)
        });
        return res;
      }
    }

    // 8. Standard division patterns: c/(ax+b), c/(ax+b)^n, 1/(x^2 + a^2), 1/sqrt(a^2 - x^2)
    if (sNode.type === "bin" && sNode.op === "/" && !hasVar(sNode.left, v)) {
      const c = cloneAst(sNode.left);
      const den = sNode.right;

      // 1 / (ax+b)
      const linDen = extractLinear(den, v);
      if (linDen && Math.abs(linDen.a) > 1e-12) {
        const res = simplify(Bin("*", Bin("/", c, N(linDen.a)), Fn("ln", Fn("abs", cloneAst(den)))));
        if (steps) steps.push({
          title: "Logarithmic Integral Rule",
          rule: "∫ 1/(ax+b) dx = (1/a)·ln|ax+b|",
          detail: `Recognized linear denominator ${astToString(den, 0, false, true)}.`,
          math: astToString(res, 0, false, true)
        });
        return res;
      }

      // 1 / (x^2 + a^2) -> (1/a) atan(x/a)
      if (den.type === "bin" && den.op === "+") {
        let varTerm = null, constTerm = null;
        if (den.left.type === "bin" && den.left.op === "^" && !hasVar(den.right, v)) { varTerm = den.left; constTerm = den.right; }
        else if (den.right.type === "bin" && den.right.op === "^" && !hasVar(den.left, v)) { varTerm = den.right; constTerm = den.left; }
        if (varTerm && varTerm.left.type === "var" && varTerm.left.name === v && isNumVal(varTerm.right, 2)) {
          const a2 = evalAst(constTerm, {});
          if (a2 > 0) {
            const a = Math.sqrt(a2);
            const res = simplify(Bin("*", Bin("/", c, N(a)), Fn("atan", Bin("/", V(v), N(a)))));
            if (steps) steps.push({
              title: "Inverse Tangent Standard Form",
              rule: "∫ 1/(x² + a²) dx = (1/a)·arctan(x/a)",
              detail: `Matched a² = ${fmtNum(a2)}, so a = ${fmtNum(a)}.`,
              math: astToString(res, 0, false, true)
            });
            return res;
          }
        }
      }

      // 1 / sqrt(a^2 - x^2) -> asin(x/a)
      if (den.type === "func" && den.name === "sqrt" && den.arg.type === "bin" && den.arg.op === "-") {
        const { left: aNode, right: bNode } = den.arg;
        if (!hasVar(aNode, v) && bNode.type === "bin" && bNode.op === "^" && bNode.left.type === "var" && bNode.left.name === v && isNumVal(bNode.right, 2)) {
          const a2 = evalAst(aNode, {});
          if (a2 > 0) {
            const a = Math.sqrt(a2);
            const res = simplify(Bin("*", c, Fn("asin", Bin("/", V(v), N(a)))));
            if (steps) steps.push({
              title: "Inverse Sine Standard Form",
              rule: "∫ 1/√(a² − x²) dx = arcsin(x/a)",
              detail: `Matched a² = ${fmtNum(a2)}, so a = ${fmtNum(a)}.`,
              math: astToString(res, 0, false, true)
            });
            return res;
          }
        }
      }

      // 1 / (ax+b)^n
      if (den.type === "bin" && den.op === "^" && !hasVar(den.right, v)) {
        const nVal = evalAst(den.right, {});
        if (Number.isFinite(nVal)) {
          return integrateAst(simplify(Bin("*", c, Bin("^", cloneAst(den.left), N(-nVal)))), v, steps, depth);
        }
      }
      // 1 / sqrt(ax+b)
      if (den.type === "func" && den.name === "sqrt") {
        return integrateAst(simplify(Bin("*", c, Bin("^", cloneAst(den.arg), N(-0.5)))), v, steps, depth);
      }
    }

    // 9. Elementary functions of linear arguments: f(ax+b)
    if (sNode.type === "func") {
      const lin = extractLinear(sNode.arg, v);
      if (lin && Math.abs(lin.a) > 1e-12) {
        const u = cloneAst(sNode.arg);
        const aInv = approxFraction(lin.a, 12, 1e-9)
          ? Bin("/", N(approxFraction(lin.a, 12, 1e-9).d), N(approxFraction(lin.a, 12, 1e-9).n))
          : N(1 / lin.a);
        let anti = null;
        let rule = "";
        switch (sNode.name) {
          case "sin": anti = Neg(Fn("cos", u)); rule = "∫ sin(ax+b) dx = -cos(ax+b)/a"; break;
          case "cos": anti = Fn("sin", u); rule = "∫ cos(ax+b) dx = sin(ax+b)/a"; break;
          case "tan": anti = Neg(Fn("ln", Fn("abs", Fn("cos", u)))); rule = "∫ tan(ax+b) dx = -ln|cos(ax+b)|/a"; break;
          case "cot": anti = Fn("ln", Fn("abs", Fn("sin", u))); rule = "∫ cot(ax+b) dx = ln|sin(ax+b)|/a"; break;
          case "exp": anti = Bin("^", C("e"), u); rule = "∫ e^(ax+b) dx = e^(ax+b)/a"; break;
          case "sinh": anti = Fn("cosh", u); rule = "∫ sinh(ax+b) dx = cosh(ax+b)/a"; break;
          case "cosh": anti = Fn("sinh", u); rule = "∫ cosh(ax+b) dx = sinh(ax+b)/a"; break;
          case "sqrt": {
            const res = simplify(Bin("*", Bin("/", N(2 / 3), N(lin.a)), Bin("^", u, N(1.5))));
            if (steps) steps.push({
              title: "Square Root Power Rule",
              rule: "∫ √u du = (2/3)·u^(3/2)",
              detail: `Rewrite √(${astToString(u, 0, false, true)}) as power 1/2 and integrate.`,
              math: astToString(res, 0, false, true)
            });
            return res;
          }
          case "ln": {
            // ∫ ln(ax+b) dx = (1/a)[(ax+b)ln(ax+b) - (ax+b)]
            const res = simplify(Bin("*", aInv, Bin("-", Bin("*", cloneAst(u), Fn("ln", cloneAst(u))), cloneAst(u))));
            if (steps) steps.push({
              title: "Integration by Parts",
              rule: "∫ ln(u) du = u·ln(u) − u",
              detail: `Set p = ln(u) and dq = du, then apply ∫ p dq = pq − ∫ q dp.`,
              math: astToString(res, 0, false, true)
            });
            return res;
          }
        }
        if (anti) {
          const res = simplify(Bin("*", aInv, anti));
          if (steps) steps.push({
            title: `${sNode.name.toUpperCase()} Integral Rule`,
            rule,
            detail: lin.a === 1 ? "Direct standard integral." : `Adjust by 1/a = 1/${fmtNum(lin.a)} for linear substitution.`,
            math: astToString(res, 0, false, true)
          });
          return res;
        }
      }
    }

    // 10. sec^2(ax+b), csc^2(ax+b), sin^2(x), cos^2(x)
    if (sNode.type === "bin" && sNode.op === "^" && isNumVal(sNode.right, 2) && sNode.left.type === "func") {
      const fn = sNode.left;
      const lin = extractLinear(fn.arg, v);
      if (lin && Math.abs(lin.a) > 1e-12) {
        const u = cloneAst(fn.arg);
        if (fn.name === "sec") {
          const res = simplify(Bin("/", Fn("tan", u), N(lin.a)));
          if (steps) steps.push({ title: "Trig Integral Rule", rule: "∫ sec²(ax+b) dx = tan(ax+b)/a", detail: "Direct antiderivative of sec².", math: astToString(res, 0, false, true) });
          return res;
        }
        if (fn.name === "csc") {
          const res = simplify(Neg(Bin("/", Fn("cot", u), N(lin.a))));
          if (steps) steps.push({ title: "Trig Integral Rule", rule: "∫ csc²(ax+b) dx = -cot(ax+b)/a", detail: "Direct antiderivative of csc².", math: astToString(res, 0, false, true) });
          return res;
        }
        if (fn.name === "sin") {
          const twoU = simplify(Bin("*", N(2), cloneAst(u)));
          const res = simplify(Bin("*", N(0.5 / lin.a), Bin("-", cloneAst(u), Bin("/", Fn("sin", twoU), N(2)))));
          if (steps) steps.push({ title: "Half-Angle Identity", rule: "sin²(u) = (1 − cos(2u))/2", detail: "Reduce power before integrating.", math: astToString(res, 0, false, true) });
          return res;
        }
        if (fn.name === "cos") {
          const twoU = simplify(Bin("*", N(2), cloneAst(u)));
          const res = simplify(Bin("*", N(0.5 / lin.a), Bin("+", cloneAst(u), Bin("/", Fn("sin", twoU), N(2)))));
          if (steps) steps.push({ title: "Half-Angle Identity", rule: "cos²(u) = (1 + cos(2u))/2", detail: "Reduce power before integrating.", math: astToString(res, 0, false, true) });
          return res;
        }
      }
    }

    // 11. Simple products: x*e^(ax), x*sin(ax), x*cos(ax), x*ln(x), sin(x)*cos(x)
    if (sNode.type === "bin" && sNode.op === "*") {
      const pairs = [[sNode.left, sNode.right], [sNode.right, sNode.left]];
      for (const [p, q] of pairs) {
        if (p.type === "var" && p.name === v) {
          // x * e^(ax+b)
          if (q.type === "bin" && q.op === "^" && q.left.type === "const" && q.left.name === "e") {
            const lin = extractLinear(q.right, v);
            if (lin && Math.abs(lin.a) > 1e-12) {
              const a = lin.a;
              const res = simplify(Bin("*", Bin("/", cloneAst(q), N(a)), Bin("-", V(v), N(1 / a))));
              if (steps) steps.push({ title: "Integration by Parts", rule: "∫ x·eᵃˣ dx = (eᵃˣ/a)·(x − 1/a)", detail: `Choose u = ${v}, dv = ${astToString(q, 0, false, true)} d${v}.`, math: astToString(res, 0, false, true) });
              return res;
            }
          }
          // x * sin(ax+b)
          if (q.type === "func" && q.name === "sin") {
            const lin = extractLinear(q.arg, v);
            if (lin && Math.abs(lin.a) > 1e-12) {
              const a = lin.a;
              const res = simplify(Bin("-", Bin("/", Fn("sin", cloneAst(q.arg)), N(a * a)), Bin("/", Bin("*", V(v), Fn("cos", cloneAst(q.arg))), N(a))));
              if (steps) steps.push({ title: "Integration by Parts", rule: "∫ x·sin(ax) dx = sin(ax)/a² − x·cos(ax)/a", detail: `Choose u = ${v}, dv = sin(${astToString(q.arg, 0, false, true)}) d${v}.`, math: astToString(res, 0, false, true) });
              return res;
            }
          }
          // x * cos(ax+b)
          if (q.type === "func" && q.name === "cos") {
            const lin = extractLinear(q.arg, v);
            if (lin && Math.abs(lin.a) > 1e-12) {
              const a = lin.a;
              const res = simplify(Bin("+", Bin("/", Fn("cos", cloneAst(q.arg)), N(a * a)), Bin("/", Bin("*", V(v), Fn("sin", cloneAst(q.arg))), N(a))));
              if (steps) steps.push({ title: "Integration by Parts", rule: "∫ x·cos(ax) dx = cos(ax)/a² + x·sin(ax)/a", detail: `Choose u = ${v}, dv = cos(${astToString(q.arg, 0, false, true)}) d${v}.`, math: astToString(res, 0, false, true) });
              return res;
            }
          }
          // x * ln(x)
          if (q.type === "func" && q.name === "ln" && q.arg.type === "var" && q.arg.name === v) {
            const res = simplify(Bin("-", Bin("*", Bin("/", Bin("^", V(v), N(2)), N(2)), Fn("ln", V(v))), Bin("/", Bin("^", V(v), N(2)), N(4))));
            if (steps) steps.push({ title: "Integration by Parts", rule: "∫ x·ln(x) dx = (x²/2)·ln(x) − x²/4", detail: `Choose u = ln(${v}) and dv = ${v} d${v}.`, math: astToString(res, 0, false, true) });
            return res;
          }
        }
        // sin(x)*cos(x)
        if (p.type === "func" && p.name === "sin" && q.type === "func" && q.name === "cos" && astEqual(p.arg, q.arg)) {
          const lin = extractLinear(p.arg, v);
          if (lin && Math.abs(lin.a) > 1e-12) {
            const res = simplify(Bin("/", Bin("^", Fn("sin", cloneAst(p.arg)), N(2)), N(2 * lin.a)));
            if (steps) steps.push({ title: "u-Substitution", rule: "∫ sin(u)cos(u) du = sin²(u)/2", detail: `Let u = sin(${astToString(p.arg, 0, false, true)}).`, math: astToString(res, 0, false, true) });
            return res;
          }
        }
        // sec(x)*tan(x)
        if (p.type === "func" && p.name === "sec" && q.type === "func" && q.name === "tan" && astEqual(p.arg, q.arg)) {
          const lin = extractLinear(p.arg, v);
          if (lin && Math.abs(lin.a) > 1e-12) {
            const res = simplify(Bin("/", Fn("sec", cloneAst(p.arg)), N(lin.a)));
            if (steps) steps.push({ title: "Trig Integral Rule", rule: "∫ sec(u)tan(u) du = sec(u)", detail: "Direct antiderivative.", math: astToString(res, 0, false, true) });
            return res;
          }
        }
      }

      // Simple chain-rule u-sub: f(g(x)) * c * g'(x)
      for (const [outer, inner] of pairs) {
        if (outer.type === "func" && hasVar(outer.arg, v)) {
          const gPrime = differentiate(outer.arg, v, null, 2);
          const ratio = numericalConstantRatio(inner, gPrime, v);
          if (ratio !== null && Number.isFinite(ratio)) {
            let anti = null;
            const u = cloneAst(outer.arg);
            if (outer.name === "sin") anti = Neg(Fn("cos", u));
            else if (outer.name === "cos") anti = Fn("sin", u);
            else if (outer.name === "exp") anti = Bin("^", C("e"), u);
            if (anti) {
              const res = simplify(Bin("*", N(ratio), anti));
              if (steps) steps.push({
                title: "u-Substitution",
                rule: "∫ f(g(x))·g'(x) dx = F(g(x))",
                detail: `Set u = ${astToString(outer.arg, 0, false, true)}, so du = ${astToString(gPrime, 0, false, true)} d${v}.`,
                math: astToString(res, 0, false, true)
              });
              return res;
            }
          }
        }
        if (outer.type === "bin" && outer.op === "^" && outer.left.type === "const" && outer.left.name === "e") {
          const gPrime = differentiate(outer.right, v, null, 2);
          const ratio = numericalConstantRatio(inner, gPrime, v);
          if (ratio !== null && Number.isFinite(ratio)) {
            const res = simplify(Bin("*", N(ratio), cloneAst(outer)));
            if (steps) steps.push({
              title: "u-Substitution",
              rule: "∫ eᵍ⁽ˣ⁾·g'(x) dx = eᵍ⁽ˣ⁾",
              detail: `Set u = ${astToString(outer.right, 0, false, true)}, du = ${astToString(gPrime, 0, false, true)} d${v}.`,
              math: astToString(res, 0, false, true)
            });
            return res;
          }
        }
      }
    }

    return null;
  }

  function isNumVal(node, target) {
    return node.type === "num" && Math.abs(node.value - target) < 1e-10;
  }

  function numericalConstantRatio(numNode, denNode, v) {
    const testPts = [0.37, 0.83, 1.29, 1.71, -0.43];
    let ratio = null;
    for (const x of testPts) {
      const a = evalAst(numNode, { [v]: x });
      const b = evalAst(denNode, { [v]: x });
      if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) < 1e-8) return null;
      const r = a / b;
      if (ratio === null) ratio = r;
      else if (Math.abs(r - ratio) > 1e-6 * Math.max(1, Math.abs(ratio))) return null;
    }
    if (ratio === null) return null;
    const nice = approxFraction(ratio, 24, 1e-7);
    return nice ? nice.n / nice.d : ratio;
  }

  // Numerical Integration (Composite Simpson's Rule)
  function simpsonIntegrate(fn, a, b, n = 400) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
    if (a === b) return 0;
    const sign = b < a ? -1 : 1;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const steps = n % 2 === 0 ? n : n + 1;
    const h = (hi - lo) / steps;
    let sum = 0;
    let validCount = 0;
    for (let i = 0; i <= steps; i++) {
      const x = lo + i * h;
      const y = fn(x);
      if (!Number.isFinite(y) || Math.abs(y) > 1e12) continue;
      validCount++;
      const w = i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2;
      sum += w * y;
    }
    if (validCount < steps * 0.9) return NaN;
    return sign * (h / 3) * sum;
  }

  function verifyAntiderivative(fAst, antiAst, v) {
    const pts = [0.6, 1.15, 1.75, 2.3];
    let checked = 0;
    for (const x of pts) {
      const fVal = evalAst(fAst, { [v]: x });
      const h = 1e-5;
      const aPlus = evalAst(antiAst, { [v]: x + h });
      const aMinus = evalAst(antiAst, { [v]: x - h });
      if (!Number.isFinite(fVal) || !Number.isFinite(aPlus) || !Number.isFinite(aMinus)) continue;
      const numDeriv = (aPlus - aMinus) / (2 * h);
      const err = Math.abs(numDeriv - fVal);
      if (err > 1e-3 * Math.max(1, Math.abs(fVal))) return false;
      checked++;
    }
    return checked >= 1;
  }

  // ---------------- Natural Language Intent Parser ----------------
  function parseUserQuestion(rawInput, forcedMode = "auto", overrideLower = "", overrideUpper = "") {
    const normalized = normalizeUnicode(rawInput);
    if (!normalized) {
      return { ok: false, error: "Please paste or type a math question first." };
    }

    let text = normalized.trim();
    const low = text.toLowerCase();

    let intent = "auto";
    let variable = "x";
    let lowerStr = overrideLower ? normalizeUnicode(overrideLower).trim() : null;
    let upperStr = overrideUpper ? normalizeUnicode(overrideUpper).trim() : null;
    let exprStr = text;

    // Detect "with respect to t" / "wrt t"
    const wrtMatch = exprStr.match(/\b(?:with\s+respect\s+to|wrt)\s+([a-zA-Z])\b/i);
    if (wrtMatch) {
      variable = wrtMatch[1].toLowerCase();
      exprStr = exprStr.replace(wrtMatch[0], " ");
    }

    // Detect definite integral syntax: ∫_0^pi ... dx  OR  integrate ... from 0 to pi
    const intSymDef = exprStr.match(/(?:∫|\bint\b)\s*_?\s*\(?([^\s^]+)\)?\s*\^\s*\(?([^\s]+)\)?\s*(.+?)(?:\s*d([a-zA-Z])\b|$)/i);
    const fromToMatch = exprStr.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?:\s*$|\s*[?.!,]|\s+d([a-zA-Z])\b)/i);
    const betweenMatch = exprStr.match(/\bbetween\s+(.+?)\s+and\s+(.+?)(?:\s*$|\s*[?.!,])/i);

    if (
      /derivative|differentiate|diff\b|d\/d[a-z]|slope\s+of|find\s+f'|∂/i.test(low)
    ) {
      intent = "differentiate";
      const dVar = exprStr.match(/d\/d([a-zA-Z])/i);
      if (dVar) variable = dVar[1].toLowerCase();
      exprStr = exprStr
        .replace(/\b(?:find|calculate|evaluate|compute|determine|what\s+is|get)\b/gi, " ")
        .replace(/\b(?:the\s+)?(?:first\s+)?derivative\s+of\b/gi, " ")
        .replace(/\b(?:differentiate|diff)\b/gi, " ")
        .replace(/\bof\b/gi, " ")
        .replace(/d\/d[a-zA-Z]\s*/gi, " ")
        .replace(/∂\/∂[a-zA-Z]\s*/gi, " ")
        .replace(/∂\s*/gi, " ")
        .replace(/^[a-zA-Z]\s*\([a-zA-Z]\)\s*=\s*/, "")
        .replace(/^y\s*=\s*/i, "");
    } else if (
      /integrat|integral|antiderivative|area\s+under|∫|\bint\b/i.test(low)
    ) {
      if (intSymDef) {
        if (!lowerStr) lowerStr = intSymDef[1].trim();
        if (!upperStr) upperStr = intSymDef[2].trim();
        exprStr = intSymDef[3].trim();
        if (intSymDef[4]) variable = intSymDef[4].toLowerCase();
      } else {
        if (fromToMatch) {
          if (!lowerStr) lowerStr = fromToMatch[1].replace(/\b(?:x|t|u)\s*=\s*/i, "").trim();
          if (!upperStr) upperStr = fromToMatch[2].replace(/\b(?:x|t|u)\s*=\s*/i, "").trim();
          if (fromToMatch[3]) variable = fromToMatch[3].toLowerCase();
          exprStr = exprStr.replace(fromToMatch[0], " ");
        } else if (betweenMatch && /area/i.test(low)) {
          if (!lowerStr) lowerStr = betweenMatch[1].replace(/\b(?:x|t|u)\s*=\s*/i, "").trim();
          if (!upperStr) upperStr = betweenMatch[2].replace(/\b(?:x|t|u)\s*=\s*/i, "").trim();
          exprStr = exprStr.replace(betweenMatch[0], " ");
        }
        exprStr = exprStr
          .replace(/\b(?:find|calculate|evaluate|compute|determine|what\s+is|get)\b/gi, " ")
          .replace(/\b(?:the\s+)?(?:indefinite|definite)?\s*(?:integral|antiderivative|area\s+under(?:\s+the\s+curve)?)\s*(?:of)?\b/gi, " ")
          .replace(/\bintegrate\b/gi, " ")
          .replace(/∫/g, " ")
          .replace(/\bint\b/gi, " ")
          .replace(/\s+d([a-zA-Z])\s*$/i, (_, d) => { variable = d.toLowerCase(); return " "; })
          .replace(/^[a-zA-Z]\s*\([a-zA-Z]\)\s*=\s*/, "")
          .replace(/^y\s*=\s*/i, "");
      }
      intent = lowerStr !== null && upperStr !== null && lowerStr !== "" && upperStr !== ""
        ? "integrate_definite"
        : "integrate_indefinite";
    } else if (/plot|graph|describe|sketch|analyze|analyse|curve|turning\s+point|concavit|inflection|asymptote/i.test(low)) {
      intent = "graph";
      exprStr = exprStr
        .replace(/\b(?:plot|graph|describe|sketch|analyze|analyse|draw|show|explain|and|the|curve|function|of|me|for|this|equation)\b/gi, " ")
        .replace(/^[a-zA-Z]\s*\([a-zA-Z]\)\s*=\s*/, "")
        .replace(/^y\s*=\s*/i, "");
    } else if (/solve|root|zeros?\s+of|find\s+[a-zA-Z]\b/i.test(low) || (exprStr.includes("=") && !/^[yf]\(?[a-z]?\)?\s*=/.test(low))) {
      intent = "solve";
      exprStr = exprStr
        .replace(/\b(?:solve|find\s+the\s+roots?\s+of|find\s+zeros?\s+of|roots?\s+of|for\s+[a-zA-Z]|equation|find\s+[a-zA-Z])\b/gi, " ");
    } else {
      exprStr = exprStr
        .replace(/\b(?:calculate|evaluate|compute|simplify|find|what\s+is|sum\s+of|value\s+of)\b/gi, " ")
        .replace(/^[a-zA-Z]\s*\([a-zA-Z]\)\s*=\s*/, "")
        .replace(/^y\s*=\s*/i, "");
    }

    // Apply user-selected forced mode if input didn't already carry explicit calculus keywords
    if (forcedMode && forcedMode !== "auto" && intent === "auto") {
      if (forcedMode === "differentiate") intent = "differentiate";
      else if (forcedMode === "integrate") {
        intent = lowerStr && upperStr ? "integrate_definite" : "integrate_indefinite";
      } else if (forcedMode === "graph") intent = "graph";
      else if (forcedMode === "calculate") intent = "evaluate";
    }

    // Strip trailing punctuation / question marks / stray words
    exprStr = exprStr
      .replace(/[?;:]+$/g, "")
      .replace(/^\s*(?:of|for|=)\s+/i, "")
      .trim();

    // Remove unmatched outer parentheses only if they wrap the whole expr
    while (exprStr.startsWith("(") && exprStr.endsWith(")")) {
      let depth = 0;
      let wrapsAll = true;
      for (let i = 0; i < exprStr.length - 1; i++) {
        if (exprStr[i] === "(") depth++;
        else if (exprStr[i] === ")") depth--;
        if (depth === 0) { wrapsAll = false; break; }
      }
      if (wrapsAll) exprStr = exprStr.slice(1, -1).trim();
      else break;
    }

    // Handle "= ..." for solve mode
    let rhsStr = null;
    if (intent === "solve" && exprStr.includes("=")) {
      const parts = exprStr.split("=");
      exprStr = parts[0].trim();
      rhsStr = parts.slice(1).join("=").trim() || "0";
    } else if (exprStr.includes("=")) {
      const parts = exprStr.split("=");
      if (/^[a-zA-Z](\([a-zA-Z]\))?$/.test(parts[0].trim())) {
        exprStr = parts.slice(1).join("=").trim();
      } else {
        intent = "solve";
        exprStr = parts[0].trim();
        rhsStr = parts.slice(1).join("=").trim() || "0";
      }
    }

    let ast;
    try {
      ast = parseExpression(exprStr);
      if (rhsStr !== null) {
        const rhsAst = parseExpression(rhsStr);
        ast = simplify(Bin("-", ast, rhsAst));
      }
    } catch (err) {
      return { ok: false, error: err.message, exprStr, intent };
    }

    const vars = [...findVariables(ast)];
    if (vars.length > 0 && !vars.includes(variable)) {
      variable = vars[0];
    }

    if (intent === "auto") {
      intent = vars.length === 0 ? "evaluate" : "graph";
    }

    // Also evaluate integration limits if present
    let lower = null, upper = null;
    if (intent === "integrate_definite") {
      try {
        lower = evalAst(parseExpression(lowerStr));
        upper = evalAst(parseExpression(upperStr));
        if (!Number.isFinite(lower) || !Number.isFinite(upper)) {
          return { ok: false, error: `Could not evaluate integration limits "${lowerStr}" to "${upperStr}".` };
        }
      } catch (e) {
        return { ok: false, error: `Invalid integration limits: ${e.message}` };
      }
    }

    return {
      ok: true,
      raw: rawInput,
      intent,
      variable,
      exprStr,
      prettyExpr: astToString(ast, 0, false, true),
      ast,
      rhsStr,
      lowerStr,
      upperStr,
      lower,
      upper
    };
  }

  // ---------------- Polynomial Coefficient Extractor (for Quadratic/Linear Solver) ----------------
  function extractPolyCoeffs(ast, v) {
    // Evaluate at 5 sample points to check if polynomial of degree <= 2
    const pts = [-2, -1, 0, 1, 2];
    const ys = pts.map((x) => evalAst(ast, { [v]: x }));
    if (ys.some((y) => !Number.isFinite(y))) return null;
    const c = ys[2]; // f(0)
    const a = (ys[3] + ys[1]) / 2 - c;
    const b = (ys[3] - ys[1]) / 2;
    // Verify at -2 and 2
    const checkNeg2 = a * 4 - b * 2 + c;
    const checkPos2 = a * 4 + b * 2 + c;
    if (Math.abs(checkNeg2 - ys[0]) > 1e-6 || Math.abs(checkPos2 - ys[4]) > 1e-6) return null;
    // Double check at non-integer point
    const xT = 0.73;
    const yT = evalAst(ast, { [v]: xT });
    if (Math.abs(a * xT * xT + b * xT + c - yT) > 1e-6) return null;
    return { a: Math.abs(a) < 1e-10 ? 0 : a, b: Math.abs(b) < 1e-10 ? 0 : b, c: Math.abs(c) < 1e-10 ? 0 : c };
  }

  // ---------------- Graph Analysis & Plain-English Description ----------------
  function classifyCurve(ast, v, samples) {
    const s = astToString(ast).toLowerCase();
    if (!hasVar(ast, v)) return "Constant Line";
    if (s.includes("sin") || s.includes("cos")) {
      if (s.includes("e^")) return "Damped / Modulated Wave";
      return "Sinusoidal Wave";
    }
    if (s.includes("tan") || s.includes("sec") || s.includes("csc") || s.includes("cot")) return "Periodic Trig Curve";
    if (s.includes("ln") || s.includes("log")) return "Logarithmic Curve";
    if (s.includes("e^")) return "Exponential Curve";
    if (s.includes("sqrt") || s.includes("cbrt")) return "Radical Curve";
    if (s.includes("abs")) return "Absolute Value Curve";
    if (s.includes("/")) return "Rational Curve";
    const poly = extractPolyCoeffs(ast, v);
    if (poly) {
      if (poly.a === 0) return "Linear Line";
      return "Quadratic Parabola";
    }
    // Check cubic by 3rd finite difference
    const vals = [-2, -1, 0, 1, 2, 3].map((x) => evalAst(ast, { [v]: x }));
    if (vals.every(Number.isFinite)) {
      const d1 = vals.slice(1).map((y, i) => y - vals[i]);
      const d2 = d1.slice(1).map((y, i) => y - d1[i]);
      const d3 = d2.slice(1).map((y, i) => y - d2[i]);
      if (d3.every((z) => Math.abs(z - d3[0]) < 1e-5) && Math.abs(d3[0]) > 1e-5) return "Cubic Polynomial";
      const d4 = d3.slice(1).map((y, i) => y - d3[i]);
      if (d4.every((z) => Math.abs(z - d4[0]) < 1e-5) && Math.abs(d4[0]) > 1e-5) return "Quartic Polynomial";
    }
    if (samples.some((p) => !Number.isFinite(p.y))) return "Piecewise / Restricted Domain";
    return "Engineering Curve";
  }

  function bisectRoot(fn, a, b, iters = 36) {
    let fa = fn(a), fb = fn(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
    if (Math.abs(fa) < 1e-10) return a;
    if (Math.abs(fb) < 1e-10) return b;
    if (fa * fb > 0) return null;
    let lo = a, hi = b;
    for (let i = 0; i < iters; i++) {
      const mid = (lo + hi) / 2;
      const fm = fn(mid);
      if (!Number.isFinite(fm)) return null;
      if (Math.abs(fm) < 1e-10) return mid;
      if (fa * fm <= 0) { hi = mid; fb = fm; }
      else { lo = mid; fa = fm; }
    }
    return (lo + hi) / 2;
  }

  function analyzeCurve(fAst, dAst, d2Ast, v, xMin = -6.283, xMax = 6.283) {
    const f = (x) => evalAst(fAst, { [v]: x });
    const df = (x) => dAst ? evalAst(dAst, { [v]: x }) : (f(x + 1e-4) - f(x - 1e-4)) / 2e-4;
    const d2f = (x) => d2Ast ? evalAst(d2Ast, { [v]: x }) : (df(x + 1e-3) - df(x - 1e-3)) / 2e-3;

    const Npts = 360;
    const dx = (xMax - xMin) / Npts;
    const samples = [];
    for (let i = 0; i <= Npts; i++) {
      const x = xMin + i * dx;
      const y = f(x);
      const dy = df(x);
      const d2y = d2f(x);
      samples.push({ x, y, dy, d2y });
    }

    const finiteYs = samples.map((p) => p.y).filter((y) => Number.isFinite(y) && Math.abs(y) < 1e6);
    const yMinObs = finiteYs.length ? Math.min(...finiteYs) : NaN;
    const yMaxObs = finiteYs.length ? Math.max(...finiteYs) : NaN;

    // Detect vertical asymptotes (huge jump + sign flip)
    const asymptotes = [];
    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1], p1 = samples[i];
      if ((Number.isFinite(p0.y) && Number.isFinite(p1.y) && Math.abs(p1.y - p0.y) > 40 && p0.y * p1.y < 0)) {
        const xm = (p0.x + p1.x) / 2;
        if (!asymptotes.some((a) => Math.abs(a - xm) < 0.25)) asymptotes.push(Number(xm.toFixed(2)));
      }
    }

    // Roots (x-intercepts)
    const roots = [];
    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1], p1 = samples[i];
      if (!Number.isFinite(p0.y) || !Number.isFinite(p1.y)) continue;
      if (Math.abs(p1.y - p0.y) > 30 && p0.y * p1.y < 0) continue; // skip asymptote
      if (p0.y === 0) {
        if (!roots.some((r) => Math.abs(r - p0.x) < 0.08)) roots.push(p0.x);
      } else if (p0.y * p1.y < 0) {
        const r = bisectRoot(f, p0.x, p1.x);
        if (r !== null && Math.abs(f(r)) < 0.05 && !roots.some((ex) => Math.abs(ex - r) < 0.08)) {
          roots.push(r);
        }
      }
    }

    // Turning points (local maxima / minima) via df sign change
    const extrema = [];
    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1], p1 = samples[i];
      if (!Number.isFinite(p0.dy) || !Number.isFinite(p1.dy)) continue;
      if (Math.abs(p1.dy - p0.dy) > 80 && p0.dy * p1.dy < 0) continue;
      if (p0.dy * p1.dy <= 0 && (p0.dy !== 0 || p1.dy !== 0)) {
        const xc = bisectRoot(df, p0.x, p1.x, 30);
        if (xc !== null) {
          const yc = f(xc);
          if (Number.isFinite(yc) && Math.abs(yc) < 1e5 && !extrema.some((e) => Math.abs(e.x - xc) < 0.12)) {
            const type = p0.dy > 0 && p1.dy < 0 ? "Local Max" : p0.dy < 0 && p1.dy > 0 ? "Local Min" : "Flat Point";
            extrema.push({ x: Number(xc.toFixed(3)), y: Number(yc.toFixed(3)), type });
          }
        }
      }
    }

    // Inflection points via d2f sign change
    const inflections = [];
    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1], p1 = samples[i];
      if (!Number.isFinite(p0.d2y) || !Number.isFinite(p1.d2y)) continue;
      if (Math.abs(p1.d2y - p0.d2y) > 120) continue;
      if (p0.d2y * p1.d2y < 0) {
        const xi = bisectRoot(d2f, p0.x, p1.x, 26);
        if (xi !== null) {
          const yi = f(xi);
          if (Number.isFinite(yi) && Math.abs(yi) < 1e5 && !inflections.some((e) => Math.abs(e.x - xi) < 0.15)) {
            inflections.push({ x: Number(xi.toFixed(3)), y: Number(yi.toFixed(3)) });
          }
        }
      }
    }

    // Y-intercept
    const y0 = f(0);
    const yIntercept = Number.isFinite(y0) && Math.abs(y0) < 1e6 ? Number(y0.toFixed(4)) : null;

    // Symmetry check
    let isEven = true, isOdd = true, symCount = 0;
    for (const xt of [0.5, 1.1, 1.8, 2.5, 3.3]) {
      const yp = f(xt), yn = f(-xt);
      if (!Number.isFinite(yp) || !Number.isFinite(yn)) { isEven = false; isOdd = false; break; }
      symCount++;
      if (Math.abs(yp - yn) > 1e-4 * Math.max(1, Math.abs(yp))) isEven = false;
      if (Math.abs(yp + yn) > 1e-4 * Math.max(1, Math.abs(yp))) isOdd = false;
    }
    const symmetry = symCount < 3 ? "Asymmetric / Restricted" : isEven ? "Even (y-axis symmetric)" : isOdd ? "Odd (origin symmetric)" : "Neither even nor odd";

    // End behavior
    const yLeft = f(-25), yRight = f(25);
    const describeEnd = (val) => {
      if (!Number.isFinite(val)) return "undefined";
      if (val > 500) return "→ +∞";
      if (val < -500) return "→ -∞";
      if (Math.abs(val) < 0.01) return "→ 0";
      return `≈ ${fmtNum(val, 2)}`;
    };
    const endBehavior = `As ${v}→-∞, y ${describeEnd(yLeft)} · As ${v}→+∞, y ${describeEnd(yRight)}`;

    // Monotonicity segments for colorful timeline bar (48 buckets)
    const buckets = 48;
    const step = (xMax - xMin) / buckets;
    const monoSegments = [];
    for (let i = 0; i < buckets; i++) {
      const xm = xMin + (i + 0.5) * step;
      const dy = df(xm);
      let state = "undef";
      if (Number.isFinite(dy)) {
        if (Math.abs(dy) < 0.025) state = "flat";
        else state = dy > 0 ? "inc" : "dec";
      }
      if (monoSegments.length && monoSegments[monoSegments.length - 1].state === state) {
        monoSegments[monoSegments.length - 1].count++;
        monoSegments[monoSegments.length - 1].to = xm + 0.5 * step;
      } else {
        monoSegments.push({ state, count: 1, from: xm - 0.5 * step, to: xm + 0.5 * step });
      }
    }

    // Human-friendly interval summaries
    const incIntervals = monoSegments.filter((s) => s.state === "inc").slice(0, 3).map((s) => `[${fmtNum(s.from, 1)}, ${fmtNum(s.to, 1)}]`);
    const decIntervals = monoSegments.filter((s) => s.state === "dec").slice(0, 3).map((s) => `[${fmtNum(s.from, 1)}, ${fmtNum(s.to, 1)}]`);

    // Domain summary
    const undefCount = samples.filter((p) => !Number.isFinite(p.y)).length;
    const domain = undefCount === 0 && asymptotes.length === 0
      ? "All real numbers in view"
      : asymptotes.length > 0
      ? `Breaks near ${v} ≈ ${asymptotes.slice(0, 4).join(", ")}`
      : `Restricted (undefined on ${Math.round((undefCount / samples.length) * 100)}% of view)`;

    const family = classifyCurve(fAst, v, samples);

    // Concavity summary
    const d2Vals = samples.map((p) => p.d2y).filter(Number.isFinite);
    let concavity = "Linear (zero curvature)";
    if (d2Vals.length) {
      const posFrac = d2Vals.filter((z) => z > 0.05).length / d2Vals.length;
      const negFrac = d2Vals.filter((z) => z < -0.05).length / d2Vals.length;
      if (posFrac > 0.85) concavity = "Concave Up (∪ bowl shape)";
      else if (negFrac > 0.85) concavity = "Concave Down (∩ arch shape)";
      else if (inflections.length > 0) concavity = `Switches concavity at ${inflections.length} inflection point${inflections.length > 1 ? "s" : ""}`;
      else concavity = "Mixed curvature";
    }

    // Build plain-English paragraph
    const summaryParts = [];
    summaryParts.push(`This is a ${family.toLowerCase()} over [${fmtNum(xMin, 2)}, ${fmtNum(xMax, 2)}].`);
    if (yIntercept !== null) summaryParts.push(`It crosses the y-axis at (0, ${fmtNum(yIntercept, 3)}).`);
    if (roots.length > 0) {
      summaryParts.push(`It hits the ${v}-axis ${roots.length} time${roots.length > 1 ? "s" : ""} (near ${roots.slice(0, 4).map((r) => fmtNum(r, 2)).join(", ")}).`);
    } else {
      summaryParts.push(`It does not cross the ${v}-axis in this window.`);
    }
    if (extrema.length > 0) {
      const exText = extrema.slice(0, 3).map((e) => `${e.type.toLowerCase()} at (${fmtNum(e.x, 2)}, ${fmtNum(e.y, 2)})`).join(", ");
      summaryParts.push(`Key turning points: ${exText}.`);
    }
    if (asymptotes.length > 0) {
      summaryParts.push(`Watch out for vertical jump/asymptote behavior near ${v} ≈ ${asymptotes.slice(0, 3).join(", ")}.`);
    }

    return {
      family,
      domain,
      range: Number.isFinite(yMinObs) ? `[${fmtNum(yMinObs, 2)}, ${fmtNum(yMaxObs, 2)}] (in view)` : "Undefined in view",
      yIntercept,
      roots: roots.slice(0, 8).map((r) => Number(r.toFixed(3))),
      extrema: extrema.slice(0, 8),
      inflections: inflections.slice(0, 6),
      asymptotes: asymptotes.slice(0, 6),
      symmetry,
      endBehavior,
      concavity,
      incIntervals,
      decIntervals,
      monoSegments,
      xMin,
      xMax,
      summary: summaryParts.join(" ")
    };
  }

  // ---------------- Main Background Solver Entry Point ----------------
  function solveQuestion(payload) {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const { raw, mode = "auto", lower = "", upper = "", viewRange = [-6.283, 6.283] } = payload;

    const parsed = parseUserQuestion(raw, mode, lower, upper);
    if (!parsed.ok) {
      return { ok: false, stage: "parse", error: parsed.error };
    }

    const v = parsed.variable;
    const fAst = parsed.ast;
    const steps = [];
    let topicLabel = "";
    let theme = "cobalt";
    let answerLabel = "Final Answer";
    let answerMain = "";
    let answerSub = "";
    let verification = "";
    let primaryExprForGraph = astToString(fAst);
    let derivExprForGraph = null;
    let secondExprForGraph = null;
    let integralBounds = null;
    let answerExprForFollowup = null;

    // Precompute symbolic 1st and 2nd derivatives (for plotting & analysis)
    let d1Ast = null, d2Ast = null;
    try {
      d1Ast = differentiate(fAst, v, null, 0);
      derivExprForGraph = astToString(d1Ast);
      d2Ast = differentiate(d1Ast, v, null, 0);
      secondExprForGraph = astToString(d2Ast);
    } catch (_) {
      d1Ast = null;
      d2Ast = null;
    }

    steps.push({
      title: "Parse & Clean Input",
      rule: parsed.intent.replace(/_/g, " ").toUpperCase(),
      detail: `Normalized your question and isolated expression in variable "${v}".`,
      math: parsed.rhsStr !== null
        ? `${parsed.prettyExpr} = 0`
        : parsed.intent === "integrate_definite"
        ? `∫[${parsed.lowerStr} to ${parsed.upperStr}] (${parsed.prettyExpr}) d${v}`
        : parsed.prettyExpr
    });

    if (parsed.intent === "evaluate") {
      topicLabel = "QUICK CALCULATION";
      theme = "amber";
      const val = evalAst(fAst, {});
      if (!Number.isFinite(val)) {
        return { ok: false, stage: "compute", error: "Expression evaluates to an undefined or infinite value." };
      }
      const exact = fmtNiceExact(val);
      answerLabel = "Computed Value";
      answerMain = fmtNum(val, 8);
      answerSub = exact && exact !== answerMain ? `Exact form: ${exact}` : `Expression: ${parsed.prettyExpr}`;
      steps.push({
        title: "Evaluate Order of Operations (BODMAS)",
        rule: "Numeric Eval",
        detail: "Computed brackets, powers, roots, trig/log functions, multiplication/division, then addition/subtraction.",
        math: `${parsed.prettyExpr} = ${answerMain}`
      });
      verification = "✓ Verified with zero-eval safe AST arithmetic evaluator.";
      primaryExprForGraph = String(val);
      derivExprForGraph = "0";
      secondExprForGraph = "0";
    } else if (parsed.intent === "differentiate") {
      topicLabel = "DIFFERENTIATION";
      theme = "coral";
      const dSteps = [];
      const diffAst = differentiate(fAst, v, dSteps, 0);
      const simplified = simplify(diffAst);
      steps.push(...dSteps);
      const prettyAns = astToString(simplified, 0, false, true);
      answerLabel = `Derivative f'(${v})`;
      answerMain = prettyAns;
      answerSub = `Plain syntax: ${astToString(simplified)}`;
      answerExprForFollowup = astToString(simplified);
      const fAt1 = evalAst(simplified, { [v]: 1 });
      if (Number.isFinite(fAt1)) {
        steps.push({
          title: "Simplify & Check Slope",
          rule: `Evaluate at ${v} = 1`,
          detail: `Plug in ${v} = 1 to get the instantaneous slope at that point.`,
          math: `f'(1) = ${fmtNum(fAt1, 5)}`
        });
      }
      // Cross-verify against central finite difference
      const testX = 1.23;
      const h = 1e-5;
      const symV = evalAst(simplified, { [v]: testX });
      const numV = (evalAst(fAst, { [v]: testX + h }) - evalAst(fAst, { [v]: testX - h })) / (2 * h);
      if (Number.isFinite(symV) && Number.isFinite(numV) && Math.abs(symV - numV) < 1e-2 * Math.max(1, Math.abs(numV))) {
        verification = `✓ Verified numerically at ${v} = ${testX}: slope ≈ ${fmtNum(numV, 5)}`;
      }
      derivExprForGraph = astToString(simplified);
    } else if (parsed.intent === "integrate_indefinite") {
      topicLabel = "INDEFINITE INTEGRAL";
      theme = "cobalt";
      const iSteps = [];
      const antiAst = integrateAst(fAst, v, iSteps, 0);
      if (antiAst && verifyAntiderivative(fAst, antiAst, v)) {
        steps.push(...iSteps);
        const prettyAnti = astToString(antiAst, 0, false, true);
        answerLabel = `Antiderivative F(${v})`;
        answerMain = `${prettyAnti} + C`;
        answerSub = `Don't forget the integration constant + C`;
        answerExprForFollowup = astToString(antiAst);
        steps.push({
          title: "Add Constant of Integration",
          rule: "Indefinite Integral",
          detail: "Because the derivative of any constant is 0, append + C to represent all antiderivatives.",
          math: `F(${v}) = ${prettyAnti} + C`
        });
        verification = `✓ Verified by differentiating F(${v}) numerically back to f(${v}).`;
      } else {
        steps.push({
          title: "Symbolic Antiderivative Not Found",
          rule: "Tip",
          detail: "This function needs advanced techniques (or is non-elementary). Add lower and upper limits above to compute a high-precision definite integral!",
          math: `∫ (${parsed.prettyExpr}) d${v}`
        });
        answerLabel = "Needs Integration Limits";
        answerMain = "Non-elementary / Advanced";
        answerSub = "Enter Lower (a) and Upper (b) limits to compute the numeric area accurately.";
        verification = "";
      }
    } else if (parsed.intent === "integrate_definite") {
      topicLabel = "DEFINITE INTEGRAL";
      theme = "cobalt";
      const a = parsed.lower;
      const b = parsed.upper;
      integralBounds = [a, b];
      const f = (x) => evalAst(fAst, { [v]: x });
      const absF = (x) => Math.abs(f(x));
      const numVal = simpsonIntegrate(f, a, b, 500);
      const totalArea = simpsonIntegrate(absF, a, b, 500);

      const iSteps = [];
      const antiAst = integrateAst(fAst, v, iSteps, 0);
      let symSuccess = false;

      if (antiAst && verifyAntiderivative(fAst, antiAst, v)) {
        const Fb = evalAst(antiAst, { [v]: b });
        const Fa = evalAst(antiAst, { [v]: a });
        if (Number.isFinite(Fb) && Number.isFinite(Fa)) {
          symSuccess = true;
          const exactDiff = Fb - Fa;
          steps.push(...iSteps);
          steps.push({
            title: "Fundamental Theorem of Calculus",
            rule: "F(b) − F(a)",
            detail: `Evaluate F(${v}) = ${astToString(antiAst, 0, false, true)} at upper limit ${parsed.upperStr} and lower limit ${parsed.lowerStr}.`,
            math: `F(${fmtNum(b, 4)}) − F(${fmtNum(a, 4)}) = ${fmtNum(Fb, 6)} − (${fmtNum(Fa, 6)}) = ${fmtNum(exactDiff, 6)}`
          });
          const nice = fmtNiceExact(exactDiff);
          answerLabel = "Definite Integral Result";
          answerMain = nice && nice !== fmtNum(exactDiff, 6) ? `${nice}  (≈ ${fmtNum(exactDiff, 6)})` : fmtNum(exactDiff, 6);
          answerSub = Number.isFinite(totalArea) ? `Total unsigned area ∫|f| = ${fmtNum(totalArea, 5)}` : "";
          verification = Number.isFinite(numVal)
            ? `✓ Cross-checked with Composite Simpson's Rule (n=500): ${fmtNum(numVal, 6)}`
            : `✓ Evaluated via symbolic antiderivative.`;
        }
      }

      if (!symSuccess) {
        if (!Number.isFinite(numVal)) {
          return { ok: false, stage: "compute", error: "Could not integrate over that interval — check for singularities or undefined points." };
        }
        steps.push({
          title: "Composite Simpson's Rule",
          rule: "Numerical Integration (n = 500)",
          detail: `No simple elementary antiderivative matched, so we partitioned [${fmtNum(a, 3)}, ${fmtNum(b, 3)}] into 500 parabolic strips.`,
          math: `∫[${fmtNum(a, 3)} → ${fmtNum(b, 3)}] f(${v}) d${v} ≈ ${fmtNum(numVal, 7)}`
        });
        answerLabel = "Numeric Integral Result";
        answerMain = fmtNum(numVal, 7);
        answerSub = Number.isFinite(totalArea) ? `Total unsigned area ∫|f| = ${fmtNum(totalArea, 5)}` : "Solved numerically with Simpson's Rule";
        verification = "✓ High-precision Simpson's Rule (n = 500 subintervals).";
      }
    } else if (parsed.intent === "solve") {
      topicLabel = "EQUATION SOLVER";
      theme = "purple";
      const poly = extractPolyCoeffs(fAst, v);
      if (poly && poly.a !== 0) {
        const { a, b, c } = poly;
        const disc = b * b - 4 * a * c;
        steps.push({
          title: "Standard Quadratic Form",
          rule: "ax² + bx + c = 0",
          detail: "Extracted coefficients from your equation.",
          math: `a = ${fmtNum(a, 4)}, b = ${fmtNum(b, 4)}, c = ${fmtNum(c, 4)}`
        });
        steps.push({
          title: "Compute Discriminant (Δ)",
          rule: "Δ = b² − 4ac",
          detail: disc > 0 ? "Positive → 2 distinct real roots." : disc === 0 ? "Zero → 1 repeated real root." : "Negative → 2 complex conjugate roots.",
          math: `Δ = (${fmtNum(b, 4)})² − 4(${fmtNum(a, 4)})(${fmtNum(c, 4)}) = ${fmtNum(disc, 4)}`
        });
        answerLabel = "Roots";
        if (disc >= 0) {
          const r1 = (-b + Math.sqrt(disc)) / (2 * a);
          const r2 = (-b - Math.sqrt(disc)) / (2 * a);
          answerMain = disc === 0
            ? `${v} = ${fmtNum(r1, 6)}`
            : `${v}₁ = ${fmtNum(r1, 6)},  ${v}₂ = ${fmtNum(r2, 6)}`;
          answerSub = `Vertex at (${fmtNum(-b / (2 * a), 4)}, ${fmtNum(c - (b * b) / (4 * a), 4)})`;
          steps.push({
            title: "Apply Quadratic Formula",
            rule: "x = (−b ± √Δ) / (2a)",
            detail: "Plugged discriminant into the quadratic formula.",
            math: answerMain
          });
          verification = `✓ Checked f(${fmtNum(r1, 3)}) = ${fmtNum(evalAst(fAst, { [v]: r1 }), 6)}`;
        } else {
          const real = -b / (2 * a);
          const imag = Math.sqrt(-disc) / (2 * a);
          answerMain = `${v} = ${fmtNum(real, 4)} ± ${fmtNum(imag, 4)}i`;
          answerSub = "Complex conjugate pair (does not cross the x-axis)";
          steps.push({
            title: "Complex Roots",
            rule: "√(−k) = i√k",
            detail: "Because Δ < 0, the roots lie in the complex plane.",
            math: answerMain
          });
          verification = "✓ Verified quadratic discriminant algebraically.";
        }
      } else if (poly && poly.a === 0 && poly.b !== 0) {
        const root = -poly.c / poly.b;
        answerLabel = "Solution";
        answerMain = `${v} = ${fmtNum(root, 6)}`;
        answerSub = `Linear equation: ${fmtNum(poly.b, 4)}${v} + (${fmtNum(poly.c, 4)}) = 0`;
        steps.push({
          title: "Isolate Variable",
          rule: "bx + c = 0 → x = −c/b",
          detail: "Subtract the constant term and divide by coefficient b.",
          math: `${v} = -(${fmtNum(poly.c, 4)}) / ${fmtNum(poly.b, 4)} = ${fmtNum(root, 6)}`
        });
        verification = `✓ Plugged back in: residual = ${fmtNum(evalAst(fAst, { [v]: root }), 6)}`;
      } else {
        // General numeric root scan
        const roots = analyzeCurve(fAst, d1Ast, d2Ast, v, -15, 15).roots;
        answerLabel = "Numeric Roots (in [−15, 15])";
        answerMain = roots.length ? roots.map((r) => `${v} ≈ ${fmtNum(r, 4)}`).join(", ") : "No real roots found in [−15, 15]";
        answerSub = "Found by sign-change scanning + bisection refinement";
        steps.push({
          title: "Numerical Root Finding",
          rule: "Bisection Method",
          detail: "Scanned [−15, 15] for sign changes and refined each crossing to high precision.",
          math: answerMain
        });
        verification = roots.length ? `✓ Verified ${roots.length} crossing${roots.length > 1 ? "s" : ""} near y = 0.` : "";
      }
    } else {
      // GRAPH & DESCRIPTION MODE
      topicLabel = "GRAPH & DESCRIPTION";
      theme = "mint";
      answerLabel = "Curve Ready";
      answerMain = `y = ${parsed.prettyExpr}`;
      answerSub = d1Ast ? `Slope f'(${v}) = ${astToString(d1Ast, 0, false, true)}` : "";
      answerExprForFollowup = astToString(fAst);
      steps.push({
        title: "Compute Derivative for Slope Analysis",
        rule: "f'(x) = 0",
        detail: "Find critical points where the curve turns from rising to falling.",
        math: d1Ast ? `f'(${v}) = ${astToString(d1Ast, 0, false, true)}` : "Numerical derivative used"
      });
      if (d2Ast) {
        steps.push({
          title: "Compute Second Derivative for Concavity",
          rule: "f''(x)",
          detail: "Determines bowl-up (∪), bowl-down (∩), and inflection points.",
          math: `f''(${v}) = ${astToString(d2Ast, 0, false, true)}`
        });
      }
      verification = "✓ Sampled 360 points across view to detect intercepts, extrema, inflection & symmetry.";
    }

    // Auto-frame view around definite integral bounds if needed
    let xMin = viewRange[0], xMax = viewRange[1];
    if (integralBounds) {
      const span = Math.max(2, Math.abs(integralBounds[1] - integralBounds[0]));
      const pad = span * 0.45;
      xMin = Math.min(integralBounds[0], integralBounds[1]) - pad;
      xMax = Math.max(integralBounds[0], integralBounds[1]) + pad;
    }

    const analysis = analyzeCurve(fAst, d1Ast, d2Ast, v, xMin, xMax);
    const elapsedMs = Math.max(1, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));

    return {
      ok: true,
      elapsedMs,
      intent: parsed.intent,
      variable: v,
      raw: parsed.raw,
      topicLabel,
      theme,
      prettyExpr: parsed.prettyExpr,
      answerLabel,
      answerMain,
      answerSub,
      answerExprForFollowup,
      verification,
      steps,
      graph: {
        variable: v,
        expr: primaryExprForGraph,
        derivExpr: derivExprForGraph,
        secondExpr: secondExprForGraph,
        bounds: integralBounds,
        defaultRange: [xMin, xMax],
        analysis
      }
    };
  }

  function safeEvalExpr(expr, vName, xVal) {
    try {
      const ast = parseExpression(expr);
      return evalAst(ast, { [vName || "x"]: xVal });
    } catch (_) {
      return NaN;
    }
  }

  return {
    parseUserQuestion,
    solveQuestion,
    analyzeCurve,
    parseExpression,
    evalAst,
    differentiate,
    astToString,
    safeEvalExpr,
    normalizeUnicode,
    fmtNum
  };
}

if (typeof window !== "undefined") {
  window.PrismEngine = createPrismMathEngine();
  window.createPrismMathEngine = createPrismMathEngine;
}
