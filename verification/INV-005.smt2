; INV-005 — every value sanitizeCssColor returns from its allowlist branch is free of
; CSS/HTML breakout characters:  ;  {  }  <  >  "  '  \  &
; Code: scripts/landing/sanitize.mjs:28-42 (CSS_HEX_COLOR, CSS_NAMED_COLOR,
; CSS_FUNCTIONAL_COLOR, sanitizeCssColor). The returned value is the trimmed input `text`
; exactly when one of the three anchored regexes matches it; otherwise the caller's
; literal fallback (all fallbacks in the repo are #RRGGBB / #RRGGBBAA literals — see
; OPTIMIZATION_REPORT.md, INV-005 scope).
; Run: z3 -T:600 verification/INV-005.smt2   (expect: unsat)
;
; Model elements -> code:
;   hex    -> sanitize.mjs:28  /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
;   named  -> sanitize.mjs:29  /^[a-zA-Z]{3,20}$/
;   func   -> sanitize.mjs:30-31 /^(?:rgb|...|color)\(\s*[0-9a-zA-Z.,%\s/-]+\s*\)$/i
;             function-name alternation over-approximated by [a-zA-Z]+ (a superset, so
;             proving the superset safe proves the original safe); the `i` flag adds no
;             characters to [0-9a-zA-Z.,%\s/-] in non-unicode mode (Canonicalize never
;             maps a non-ASCII char onto ASCII), and the breakout chars have no case.
;   ws     -> ECMAScript \s = WhiteSpace ∪ LineTerminator (ECMA-262 §22.2.2.9 CharacterClassEscape)
;   JS `$` without the m flag matches only at end of input, so each regex is a full match.

(declare-const s String)

(define-fun hexd () RegLan (re.union (re.range "0" "9") (re.range "a" "f") (re.range "A" "F")))
(define-fun alpha () RegLan (re.union (re.range "a" "z") (re.range "A" "Z")))
(define-fun ws () RegLan
  (re.union (str.to_re "\u{09}") (str.to_re "\u{0a}") (str.to_re "\u{0b}") (str.to_re "\u{0c}")
            (str.to_re "\u{0d}") (str.to_re " ") (str.to_re "\u{a0}") (str.to_re "\u{1680}")
            (re.range "\u{2000}" "\u{200a}") (str.to_re "\u{2028}") (str.to_re "\u{2029}")
            (str.to_re "\u{202f}") (str.to_re "\u{205f}") (str.to_re "\u{3000}") (str.to_re "\u{feff}")))

(define-fun hex () RegLan
  (re.++ (str.to_re "#")
         (re.union ((_ re.loop 3 4) hexd) ((_ re.loop 6 6) hexd) ((_ re.loop 8 8) hexd))))
(define-fun named () RegLan ((_ re.loop 3 20) alpha))
(define-fun funcbody () RegLan
  (re.union (re.range "0" "9") alpha (str.to_re ".") (str.to_re ",") (str.to_re "%")
            ws (str.to_re "/") (str.to_re "-")))
(define-fun func () RegLan
  (re.++ (re.+ alpha) (str.to_re "(") (re.* ws) (re.+ funcbody) (re.* ws) (str.to_re ")")))

(define-fun breakout () RegLan
  (re.union (str.to_re ";") (str.to_re "{") (str.to_re "}") (str.to_re "<") (str.to_re ">")
            (str.to_re "\u{22}") (str.to_re "'") (str.to_re "\u{5c}") (str.to_re "&")))

; s is accepted by the allowlist ...
(assert (str.in_re s (re.union hex named func)))
; ... and contains a breakout character.
(assert (str.in_re s (re.++ re.all breakout re.all)))
(check-sat)
