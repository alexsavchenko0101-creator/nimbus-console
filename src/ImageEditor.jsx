import React, { useEffect, useRef, useState } from 'react';

function ImageEditor({ image, onClose, onGenerate }) {
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState('brush'); // brush, eraser
  const [brushSize, setBrushSize] = useState(30);
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [originalImage, setOriginalImage] = useState(null);

  useEffect(() => {
    if (!image) return;

    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const ctx = canvas.getContext('2d');
    const overlayCtx = overlay.getContext('2d');

    const img = new Image();
    img.src = image.dataUrl;
    img.onload = () => {
      // Set canvas size to image size (max 1024x1024)
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      canvas.width = overlay.width = img.width * scale;
      canvas.height = overlay.height = img.height * scale;

      // Draw image
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      setOriginalImage(img);

      // Setup overlay for mask drawing
      overlayCtx.fillStyle = 'rgba(0, 0, 0, 0)';
      overlayCtx.fillRect(0, 0, overlay.width, overlay.height);
    };
  }, [image]);

  const getMousePos = (e) => {
    const overlay = overlayRef.current;
    const rect = overlay.getBoundingClientRect();
    const scaleX = overlay.width / rect.width;
    const scaleY = overlay.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const startDrawing = (e) => {
    setIsDrawing(true);
    draw(e);
  };

  const stopDrawing = () => {
    setIsDrawing(false);
    const overlayCtx = overlayRef.current.getContext('2d');
    overlayCtx.beginPath();
  };

  const draw = (e) => {
    if (!isDrawing && e.type !== 'mousedown') return;

    const overlay = overlayRef.current;
    const ctx = overlay.getContext('2d');
    const pos = getMousePos(e);

    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (tool === 'brush') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
    } else {
      ctx.globalCompositeOperation = 'destination-out';
    }

    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const clearMask = () => {
    const overlay = overlayRef.current;
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      alert('Введите описание того, что хотите сгенерировать');
      return;
    }

    setIsGenerating(true);

    try {
      // Get mask as base64
      const overlay = overlayRef.current;
      const canvas = canvasRef.current;

      // Create mask canvas (white background, black masked areas)
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = overlay.width;
      maskCanvas.height = overlay.height;
      const maskCtx = maskCanvas.getContext('2d');

      // Fill with white
      maskCtx.fillStyle = 'white';
      maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

      // Draw black mask where red overlay is
      const overlayData = overlay.getContext('2d').getImageData(0, 0, overlay.width, overlay.height);
      const maskData = maskCtx.createImageData(overlay.width, overlay.height);

      for (let i = 0; i < overlayData.data.length; i += 4) {
        const alpha = overlayData.data[i + 3];
        if (alpha > 0) {
          // Masked area - black
          maskData.data[i] = 0;
          maskData.data[i + 1] = 0;
          maskData.data[i + 2] = 0;
          maskData.data[i + 3] = 255;
        } else {
          // Unmasked area - white
          maskData.data[i] = 255;
          maskData.data[i + 1] = 255;
          maskData.data[i + 2] = 255;
          maskData.data[i + 3] = 255;
        }
      }

      maskCtx.putImageData(maskData, 0, 0);

      const imageData = canvas.toDataURL('image/png');
      const maskDataUrl = maskCanvas.toDataURL('image/png');

      const result = await onGenerate({
        image: imageData,
        mask: maskDataUrl,
        prompt: prompt,
        negativePrompt: negativePrompt
      });

      if (result && result.output) {
        // Show result in chat
        onClose();
      }
    } catch (error) {
      console.error('Generation error:', error);
      alert('Ошибка генерации: ' + error.message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="image-editor-modal">
      <div className="image-editor-container">
        <div className="image-editor-header">
          <h2>Редактор изображений</h2>
          <button className="btn-ghost" onClick={onClose} disabled={isGenerating}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m18 6-12 12M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div className="image-editor-body">
          <div className="image-editor-canvas-container">
            <canvas ref={canvasRef} className="image-editor-canvas" />
            <canvas
              ref={overlayRef}
              className="image-editor-overlay"
              onMouseDown={startDrawing}
              onMouseMove={draw}
              onMouseUp={stopDrawing}
              onMouseLeave={stopDrawing}
            />
          </div>

          <div className="image-editor-controls">
            <div className="control-section">
              <label className="control-label">Инструмент</label>
              <div className="tool-buttons">
                <button
                  className={`btn-secondary ${tool === 'brush' ? 'active' : ''}`}
                  onClick={() => setTool('brush')}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15z"/>
                  </svg>
                  Кисть
                </button>
                <button
                  className={`btn-secondary ${tool === 'eraser' ? 'active' : ''}`}
                  onClick={() => setTool('eraser')}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 20H8l-4-4 7.5-7.5a2.1 2.1 0 0 1 3 3L7 19M15 5l4 4"/>
                  </svg>
                  Ластик
                </button>
                <button
                  className="btn-secondary"
                  onClick={clearMask}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5L4 6"/>
                  </svg>
                  Очистить
                </button>
              </div>
            </div>

            <div className="control-section">
              <label className="control-label">
                Размер кисти: {brushSize}px
              </label>
              <input
                type="range"
                className="slider"
                min="10"
                max="100"
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
              />
            </div>

            <div className="control-section">
              <label className="control-label">Что генерировать</label>
              <textarea
                className="textarea"
                placeholder="Опишите, что должно быть на выделенной области..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
              />
            </div>

            <div className="control-section">
              <label className="control-label">Что убрать (опционально)</label>
              <textarea
                className="textarea"
                placeholder="Что не должно быть на изображении..."
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                rows={2}
              />
            </div>

            <button
              className="btn-primary"
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
            >
              {isGenerating ? (
                <>
                  <div className="spinner" />
                  Генерация...
                </>
              ) : (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z"/>
                  </svg>
                  Сгенерировать
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ImageEditor;
