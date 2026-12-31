import React from 'react';
import { createRoot } from 'react-dom/client';
import AnimatedContent from './AnimatedContent.jsx';
export function mountEditorialAccent(node) {
  const root=createRoot(node);
  root.render(<AnimatedContent className="rt-editorial-live" trigger="mount" distance={22} direction="horizontal" initialOpacity={.75} duration={.65} ease="power3.out" wipe="right" onStart={()=>{node.dataset.rtReactBits='animated-content';node.classList.add('rt-reactbits-running');}} onComplete={()=>node.classList.remove('rt-reactbits-running')}><span className="rt-editorial-accent-line" /></AnimatedContent>);
  return ()=>{root.unmount();node.classList.remove('rt-reactbits-running');};
}
