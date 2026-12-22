// Contents of the equation palette. Each item: [latex to insert, tooltip?]
// In templates "#?" is an empty box to type into (Tab jumps between them); "#@" takes what is selected.
// Symbols show their backslash code as tooltip so it can be typed next time (e.g. \alpha + Space).

// Plain characters for symbols whose small preview MathLive draws badly.
const SHOW = { '\\longleftarrow': '⟵', '\\longrightarrow': '⟶', '\\longleftrightarrow': '⟷', '\\Longleftarrow': '⟸', '\\Longrightarrow': '⟹',
  '\\Longleftrightarrow': '⟺', '\\longmapsto': '⟼' };
const sym = (list) => list.trim().split(/\s+/).map((code) => [code, code.startsWith('\\') ? code : '', SHOW[code]]);

export const GALLERIES = [
  {
    id: 'symbols', label: 'Symbols', title: 'Symbols', kind: 'symbols',
    sections: [
      { name: 'Basic math', items: sym(`
        \\pm \\infty = \\ne \\sim \\times \\div ! \\propto < \\ll > \\gg \\le \\ge
        \\mp \\cong \\approx \\equiv \\forall \\complement \\partial \\% \\degree ℉ ℃ \\Delta \\nabla \\exists \\nexists
        \\in \\ni \\leftarrow \\uparrow \\rightarrow \\downarrow \\leftrightarrow \\therefore \\because + - \\neg \\ast \\cdot \\bullet
        \\vdots \\cdots \\ldots \\ddots \\aleph \\beth \\blacksquare \\square \\prime \\circ`).concat([
        ['\\sqrt{#?}', 'Square root  \\sqrt'], ['\\sqrt[3]{#?}', 'Cube root  \\cbrt'], ['\\sqrt[4]{#?}', 'Fourth root  \\qdrt'],
        ['\\cup', '\\cup'], ['\\cap', '\\cap'], ['\\emptyset', '\\emptyset'], ['\\varnothing', '\\varnothing'],
      ]) },
      { name: 'Operators', items: sym(`
        + - \\pm \\mp \\times \\div \\cdot \\circ \\bullet \\ast \\star \\oplus \\ominus \\otimes \\oslash \\odot
        \\wedge \\vee \\cap \\cup \\sqcap \\sqcup \\setminus \\uplus \\dagger \\ddagger \\wr \\diamond \\triangleleft \\triangleright
        \\ltimes \\rtimes \\bowtie \\amalg`) },
      { name: 'Relations', items: sym(`
        = \\ne < > \\le \\ge \\leqq \\geqq \\ll \\gg \\lll \\ggg \\nless \\ngtr \\nleq \\ngeq
        \\approx \\simeq \\cong \\ncong \\sim \\nsim \\equiv \\propto \\doteq \\triangleq \\coloneqq
        \\prec \\succ \\preceq \\succeq \\subset \\supset \\subseteq \\supseteq \\subsetneq \\supsetneq \\nsubseteq \\nsupseteq
        \\in \\notin \\ni \\perp \\parallel \\nparallel \\mid \\nmid \\vdash \\models \\asymp`) },
      { name: 'Arrows', items: sym(`
        \\leftarrow \\rightarrow \\uparrow \\downarrow \\leftrightarrow \\updownarrow \\Leftarrow \\Rightarrow \\Uparrow \\Downarrow
        \\Leftrightarrow \\Updownarrow \\longleftarrow \\longrightarrow \\longleftrightarrow \\Longleftarrow \\Longrightarrow
        \\Longleftrightarrow \\mapsto \\longmapsto \\nearrow \\searrow \\swarrow \\nwarrow \\hookleftarrow \\hookrightarrow
        \\leftharpoonup \\rightharpoonup \\leftharpoondown \\rightharpoondown \\rightleftharpoons \\leftrightharpoons
        \\circlearrowleft \\circlearrowright \\twoheadrightarrow \\leadsto \\nleftarrow \\nrightarrow \\nLeftarrow \\nRightarrow`) },
      { name: 'Sets and logic', items: sym(`
        \\forall \\exists \\nexists \\neg \\wedge \\vee \\Rightarrow \\Leftrightarrow \\top \\bot \\in \\notin \\subset \\subseteq
        \\cup \\cap \\setminus \\emptyset \\complement \\wp \\vdash \\models \\therefore \\because`).concat([
        ['\\mathbb{N}', '\\doubleN'], ['\\mathbb{Z}', '\\doubleZ'], ['\\mathbb{Q}', '\\doubleQ'], ['\\mathbb{R}', '\\doubleR'], ['\\mathbb{C}', '\\doubleC'],
        ['\\mathbb{P}', '\\mathbb{P}'], ['\\mathbb{E}', '\\mathbb{E}'],
      ]) },
      { name: 'Letter-like and Hebrew', items: sym(`
        \\hbar \\ell \\wp \\Re \\Im \\imath \\jmath \\partial \\nabla \\infty \\aleph \\beth \\gimel \\daleth`).concat([
        ['\\mathcal{L}', '\\mathcal{L}'], ['\\mathcal{F}', '\\mathcal{F}'], ['\\mathcal{O}', '\\mathcal{O}'], ['\\mathcal{N}', '\\mathcal{N}'],
        ['\\mathscr{H}', '\\mathscr{H}'], ['\\mathfrak{g}', '\\mathfrak{g}'], ['\\mathrm{i}', 'Upright i  \\mathrm{i}'],
        ['\\mathrm{e}', 'Upright e  \\mathrm{e}'], ['\\mathrm{d}', 'Upright d  \\mathrm{d}'],
      ]) },
      { name: 'Geometry and misc', items: sym(`
        \\angle \\measuredangle \\sphericalangle \\perp \\parallel \\triangle \\square \\Diamond \\circ \\degree \\prime
        ″ ‴ \\cdots \\ldots \\vdots \\ddots \\checkmark \\dagger \\S ¶ © \\$ \\pounds € \\yen`) },
    ],
  },
  {
    id: 'greek', label: 'αβγ', title: 'Greek letters', kind: 'symbols',
    sections: [
      { name: 'Lowercase', items: sym(`\\alpha \\beta \\gamma \\delta \\epsilon \\varepsilon \\zeta \\eta \\theta \\vartheta \\iota \\kappa
        \\lambda \\mu \\nu \\xi o \\pi \\varpi \\rho \\varrho \\sigma \\varsigma \\tau \\upsilon \\phi \\varphi \\chi \\psi \\omega`) },
      { name: 'Uppercase', items: sym(`A B \\Gamma \\Delta E Z H \\Theta I K \\Lambda M N \\Xi O \\Pi P \\Sigma T \\Upsilon \\Phi X \\Psi \\Omega`) },
    ],
  },
  {
    id: 'fraction', label: '\\frac{x}{y}', title: 'Fractions', kind: 'structs',
    sections: [
      { name: 'Fractions', items: [['\\frac{#?}{#?}', 'Stacked fraction  (type a/b then Space)'], ['\\class{eqbody}{#?}\\char"2F \\class{eqbody}{#?}', 'Linear fraction'], ['{}^{#?}\\!/_{#?}', 'Skewed fraction'],
        ['\\tfrac{#?}{#?}', 'Small fraction'], ['\\cfrac{#?}{#?}', 'Continued fraction'], ['\\binom{#?}{#?}', 'Binomial coefficient']] },
      { name: 'Common', items: [['\\frac{\\mathrm{d}y}{\\mathrm{d}x}'], ['\\frac{\\mathrm{d}}{\\mathrm{d}x}'], ['\\frac{\\partial y}{\\partial x}'],
        ['\\frac{\\partial}{\\partial x}'], ['\\frac{\\partial^2 #?}{\\partial #?^2}'], ['\\frac{\\Delta y}{\\Delta x}'], ['\\frac{1}{2}'], ['\\frac{\\pi}{2}']] },
    ],
  },
  {
    id: 'script', label: 'e^x', title: 'Superscripts and subscripts', kind: 'structs',
    sections: [
      { name: 'Scripts', items: [['\\class{eqbody}{#?}^{#?}', 'Superscript  (type x^2 then Space)'], ['\\class{eqbody}{#?}_{#?}', 'Subscript  (type x_1 then Space)'],
        ['\\class{eqbody}{#?}_{#?}^{#?}', 'Subscript and superscript'], ['{}_{#?}^{#?}\\class{eqbody}{#?}', 'Left subscript and superscript']] },
      { name: 'Common', items: [['x^{2}'], ['x_{n}'], ['x_{i}^{2}'], ['e^{-i\\omega t}'], ['e^{#?}'], ['10^{#?}'], ['{}_{n}C_{k}'], ['f^{-1}'], ["f'(x)"], ["f''(x)"]] },
    ],
  },
  {
    id: 'radical', label: '\\sqrt{x}', title: 'Roots', kind: 'structs',
    sections: [
      { name: 'Roots', items: [['\\sqrt{#?}', 'Square root  \\sqrt'], ['\\sqrt[#?]{#?}', 'Root with index'], ['\\sqrt[3]{#?}', 'Cube root  \\cbrt'], ['\\sqrt[4]{#?}', 'Fourth root  \\qdrt']] },
      { name: 'Common', items: [['\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}'], ['\\sqrt{a^2+b^2}'], ['\\sqrt{x^2+y^2}']] },
    ],
  },
  {
    id: 'integral', label: '\\int', title: 'Integrals', kind: 'structs',
    sections: [
      { name: 'Integrals', items: [['\\int #?', 'Integral  \\int'], ['\\int_{#?}^{#?} #?', 'Integral with limits'], ['\\int_{#?} #?', 'Integral over a region'],
        ['\\iint #?', 'Double integral  \\iint'], ['\\iint_{#?} #?'], ['\\iiint #?', 'Triple integral  \\iiint'], ['\\iiint_{#?} #?'],
        ['\\oint #?', 'Contour integral  \\oint'], ['\\oint_{#?} #?'],
        ['\\oiint #?', 'Surface integral  \\oiint'], ['\\oiint_{#?} #?'], ['\\oiiint #?', 'Volume integral  \\oiiint']] },
      { name: 'Differentials and common', items: [['\\mathrm{d}x', 'dx'], ['\\mathrm{d}y', 'dy'], ['\\mathrm{d}t', 'dt'], ['\\mathrm{d}\\theta', 'dθ'],
        ['\\mathrm{d}#?', 'd…'], ['\\int_{#?}^{#?} #?\\,\\mathrm{d}#?', 'Integral with limits and d…'], ['\\int_{0}^{\\infty}'], ['\\int_{-\\infty}^{\\infty}'],
        ['\\int_{a}^{b} f(x)\\,\\mathrm{d}x'], ['\\left.#?\\right|_{#?}^{#?}', 'Evaluated from … to …']] },
    ],
  },
  {
    id: 'largeop', label: '\\sum', title: 'Sums, products and other large operators', kind: 'structs',
    sections: [
      { name: 'Large operators', items: [['\\sum #?', 'Sum  \\sum'], ['\\sum_{#?}^{#?} #?', 'Sum with limits'], ['\\sum_{#?} #?', 'Sum with subscript'],
        ['\\prod #?', 'Product  \\prod'], ['\\prod_{#?}^{#?} #?'], ['\\coprod_{#?}^{#?} #?', 'Coproduct'],
        ['\\bigcup_{#?}^{#?} #?', 'Union'], ['\\bigcap_{#?}^{#?} #?', 'Intersection'], ['\\bigvee_{#?} #?', 'Logical or'], ['\\bigwedge_{#?} #?', 'Logical and'],
        ['\\bigoplus_{#?} #?', 'Direct sum'], ['\\bigotimes_{#?} #?', 'Tensor product'], ['\\bigodot_{#?} #?'], ['\\biguplus_{#?} #?'], ['\\bigsqcup_{#?} #?']] },
      { name: 'Common', items: [['\\sum_{i=1}^{n}'], ['\\sum_{k=0}^{\\infty}'], ['\\sum_{n=1}^{\\infty}'], ['\\prod_{i=1}^{n}'], ['\\bigcup_{i=1}^{n}'], ['\\bigcap_{i=1}^{n}']] },
    ],
  },
  {
    id: 'bracket', label: '\\left(x\\right)', title: 'Brackets', kind: 'structs',
    sections: [
      { name: 'Brackets that grow with their content', items: [['\\left(#?\\right)'], ['\\left[#?\\right]'], ['\\left\\{#?\\right\\}'], ['\\left\\langle #?\\right\\rangle'],
        ['\\left|#?\\right|', 'Absolute value'], ['\\left\\|#?\\right\\|', 'Norm'], ['\\left\\lfloor #?\\right\\rfloor', 'Floor'], ['\\left\\lceil #?\\right\\rceil', 'Ceiling'],
        ['\\left[#?\\right)', 'Half-open interval'], ['\\left(#?\\right]', 'Half-open interval'], ['\\left]#?\\right[', 'Open interval'],
        ['\\left\\langle #?\\middle| #?\\right\\rangle', 'Bra-ket'], ['\\left|#?\\right\\rangle', 'Ket'], ['\\left\\langle #?\\right|', 'Bra'],
        ['\\left\\{#?\\middle| #?\\right\\}', 'Set builder'], ['\\left.#?\\right|_{#?}', 'Evaluation bar']] },
      { name: 'Cases and braces', items: [['\\begin{cases}#?&#?\\\\#?&#?\\end{cases}', 'Cases (2)'], ['\\begin{cases}#?&#?\\\\#?&#?\\\\#?&#?\\end{cases}', 'Cases (3)'],
        ['\\overbrace{#?}^{#?}', 'Brace above'], ['\\underbrace{#?}_{#?}', 'Brace below'], ['\\binom{#?}{#?}', 'Binomial']] },
    ],
  },
  {
    id: 'function', label: '\\sin\\theta', title: 'Functions', kind: 'structs',
    sections: [
      { name: 'Trigonometric', items: [['\\sin #?'], ['\\cos #?'], ['\\tan #?'], ['\\cot #?'], ['\\sec #?'], ['\\csc #?'],
        ['\\sin^{-1} #?'], ['\\cos^{-1} #?'], ['\\tan^{-1} #?'], ['\\arcsin #?'], ['\\arccos #?'], ['\\arctan #?'],
        ['\\sin^{2} #?'], ['\\cos^{2} #?'], ['\\sinh #?'], ['\\cosh #?'], ['\\tanh #?'], ['\\coth #?']] },
      { name: 'Other functions', items: [['\\log #?'], ['\\log_{#?} #?'], ['\\ln #?'], ['\\lg #?'], ['\\exp #?'], ['\\det #?'], ['\\dim #?'], ['\\ker #?'],
        ['\\arg #?'], ['\\gcd #?'], ['\\deg #?'], ['\\operatorname{sgn} #?'], ['\\class{eqfn}{#?}\\left(#?\\right)', 'Custom function name']] },
    ],
  },
  {
    id: 'accent', label: '\\vec{a}', title: 'Accents and decorations', kind: 'structs',
    sections: [
      { name: 'Accents', items: [['\\dot{#?}', 'Dot  \\dot'], ['\\ddot{#?}', 'Two dots  \\ddot'], ['\\dddot{#?}', 'Three dots'], ['\\hat{#?}', 'Hat  \\hat'],
        ['\\check{#?}'], ['\\tilde{#?}', 'Tilde  \\tilde'], ['\\acute{#?}'], ['\\grave{#?}'], ['\\breve{#?}'], ['\\bar{#?}', 'Bar  \\bar'], ['\\vec{#?}', 'Vector arrow  \\vec'],
        ['\\mathring{#?}']] },
      { name: 'Over and under', items: [['\\overline{#?}', 'Overbar  \\overline'], ['\\underline{#?}', 'Underbar  \\underline'], ['\\overrightarrow{#?}', 'Arrow above'],
        ['\\overleftarrow{#?}'], ['\\overleftrightarrow{#?}'], ['\\widehat{#?}'], ['\\widetilde{#?}'], ['\\overbrace{#?}'], ['\\underbrace{#?}'],
        ['\\boxed{#?}', 'Box around  \\boxed'], ['\\cancel{#?}', 'Crossed out  \\cancel'], ['\\overrightarrow{AB}'], ['\\overline{AB}']] },
    ],
  },
  {
    id: 'limit', label: '\\lim', title: 'Limits, maxima and minima', kind: 'structs',
    sections: [
      { name: 'Limits', items: [['\\lim_{#?} #?', 'Limit  (type lim_(x->0) then Space)'], ['\\lim_{#? \\to #?} #?'], ['\\lim_{n\\to\\infty} #?'], ['\\lim_{x\\to 0} #?'],
        ['\\lim_{x\\to 0^{+}} #?'], ['\\limsup_{#?} #?'], ['\\liminf_{#?} #?']] },
      { name: 'Max, min, sup, inf', items: [['\\max_{#?} #?'], ['\\min_{#?} #?'], ['\\sup_{#?} #?'], ['\\inf_{#?} #?'], ['\\operatorname*{arg\\,max}_{#?} #?', 'arg max'],
        ['\\operatorname*{arg\\,min}_{#?} #?', 'arg min']] },
    ],
  },
  {
    id: 'operator', label: '\\overset{a}{\\to}', title: 'Operator structures', kind: 'structs',
    sections: [
      { name: 'Stacked', items: [['\\overset{#?}{#?}', 'Something above'], ['\\underset{#?}{#?}', 'Something below'], ['\\xrightarrow{#?}', 'Arrow with text'],
        ['\\xleftarrow{#?}'], ['\\xrightarrow[#?]{#?}', 'Arrow with text above and below'], ['\\overset{\\mathrm{def}}{=}'], ['\\overset{!}{=}'], ['\\coloneqq'],
        ['\\triangleq'], ['\\stackrel{?}{=}']] },
    ],
  },
  {
    id: 'matrix', label: '\\begin{pmatrix}\\cdot&\\cdot\\\\\\cdot&\\cdot\\end{pmatrix}', title: 'Matrices', kind: 'structs', matrix: true,
    sections: [
      { name: 'Matrices', items: [['\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', '2×2 in round brackets'], ['\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}', '2×2 in square brackets'],
        ['\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}', 'Determinant 2×2'], ['\\begin{matrix}#?&#?\\\\#?&#?\\end{matrix}', '2×2 without brackets'],
        ['\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}', '3×3'], ['\\begin{bmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{bmatrix}', '3×3 in square brackets'],
        ['\\begin{vmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{vmatrix}', 'Determinant 3×3'], ['\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', 'Column vector (2)'],
        ['\\begin{pmatrix}#?\\\\#?\\\\#?\\end{pmatrix}', 'Column vector (3)'], ['\\begin{pmatrix}#?&#?\\end{pmatrix}', 'Row vector (2)'], ['\\begin{pmatrix}#?&#?&#?\\end{pmatrix}', 'Row vector (3)'],
        ['\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}', 'Identity 2×2'], ['\\begin{pmatrix}1&0&0\\\\0&1&0\\\\0&0&1\\end{pmatrix}', 'Identity 3×3'],
        ['\\begin{pmatrix}#?&\\cdots&#?\\\\\\vdots&\\ddots&\\vdots\\\\#?&\\cdots&#?\\end{pmatrix}', 'General matrix with dots'],
        ['\\begin{aligned}#?&=#?\\\\#?&=#?\\end{aligned}', 'Equations lined up at =']] },
    ],
  },
];

// Office/OneNote backslash names that aren't standard LaTeX: typed as \name + Space.
export const OFFICE_SYMBOLS = {
  doubleR: '\\mathbb{R}', doubleN: '\\mathbb{N}', doubleZ: '\\mathbb{Z}', doubleQ: '\\mathbb{Q}', doubleC: '\\mathbb{C}', doubleP: '\\mathbb{P}',
  doubleE: '\\mathbb{E}', superset: '\\supset', superseteq: '\\supseteq', inc: '\\Delta', degc: '℃', degf: '℉',
  infinity: '\\infty', qed: '\\blacksquare', naryand: '\\bigwedge',
  ndiv: '\\nmid', dd: '\\mathrm{d}', ee: '\\mathrm{e}', ii: '\\mathrm{i}',
};
// Backslash names that create a structure to type into.
export const OFFICE_STRUCTS = {
  cbrt: '\\sqrt[3]{#?}', qdrt: '\\sqrt[4]{#?}', overbar: '\\overline{#?}', underbar: '\\underline{#?}', abs: '\\left|#?\\right|',
  norm: '\\left\\|#?\\right\\|', floor: '\\left\\lfloor #?\\right\\rfloor', ceil: '\\left\\lceil #?\\right\\rceil', box: '\\boxed{#?}',
  rect: '\\boxed{#?}', matrix: '\\begin{matrix}#?&#?\\\\#?&#?\\end{matrix}', pmatrix: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}',
  bmatrix: '\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}', vmatrix: '\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}',
  cases: '\\begin{cases}#?&#?\\\\#?&#?\\end{cases}', eqarray: '\\begin{aligned}#?&=#?\\\\#?&=#?\\end{aligned}', ket: '\\left|#?\\right\\rangle',
  bra: '\\left\\langle #?\\right|', braket: '\\left\\langle #?\\middle| #?\\right\\rangle', tvec: '\\overleftrightarrow{#?}', hvec: '\\overrightarrow{#?}',
  binomial: '\\binom{#?}{#?}', limit: '\\lim_{#?} #?',
};
