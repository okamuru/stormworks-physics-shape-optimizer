'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from '@/components/ui/resizable';

/** The preview stays mounted when the manager opens, closes or changes layout. */
export function BodyPreviewLayout({
  children,
  layers,
  management,
}: {
  children: ReactNode;
  layers: ReactNode;
  management: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      // A hidden physics tab has no layout. Keep the current split until it returns.
      if (entry.contentRect.width > 0) setNarrow(entry.contentRect.width < 720);
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={container}
      className={`body-preview-layout${management ? ' managing' : ''}${narrow ? ' narrow' : ''}`}
    >
      <ResizablePanelGroup orientation={narrow ? 'vertical' : 'horizontal'}>
        <ResizablePanel
          id="physics-preview"
          defaultSize={narrow ? '40%' : '60%'}
          minSize={management ? (narrow ? '320px' : '240px') : '0%'}
        >
          {children}
        </ResizablePanel>
        {management && (
          <>
            <ResizableHandle
              withHandle
              aria-label="Resize Body Layers"
              className="body-layer-divider"
            />
            <ResizablePanel
              id="body-layers"
              defaultSize={narrow ? '60%' : '40%'}
              minSize={narrow ? '620px' : '340px'}
            >
              {layers}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  );
}
