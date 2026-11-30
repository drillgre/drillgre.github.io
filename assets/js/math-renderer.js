(() => {
  "use strict";
  const dollar = String.fromCharCode(36);
  const delimiters = [
    {left:"\\\\(",right:"\\\\)",display:false},
    {left:"\\\\[",right:"\\\\]",display:true},
    {left:dollar+dollar,right:dollar+dollar,display:true},
    {left:dollar,right:dollar,display:false}
  ];
  const config = {
    delimiters,
    throwOnError:false,
    strict:"ignore",
    trust:false,
    ignoredTags:["script","noscript","style","textarea","pre","code","option"],
    ignoredClasses:["katex","no-math-render"]
  };
  function render(root) {
    if (!root || !window.renderMathInElement) return;
    if (root.nodeType === 1 && root.closest && root.closest(".katex")) return;
    try { window.renderMathInElement(root,config); }
    catch (error) { console.warn("DrillGRE math rendering skipped:",error); }
  }
  function start() {
    window.DrillGREMath = {
      render,
      refresh: () => render(document.body)
    };
    render(document.body);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();