import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';

// ────────────────────────────────────────────────────────────────
// 손가락·마우스 서명 칸 (웹 서약, QR 첫 이용, 학부모 서명 화면이 함께 씀)
//   ref: clear() / getCanvas() / isEmpty()
//   다크 모드: 휴대폰·브라우저가 강제로 어둡게 바꾸면 칸 바탕이 어두워져 검은 서명이 안 보임
//     → 흰색을 칠한 바탕 캔버스를 아래에 깔아 둠 (캔버스 그림은 강제 다크 모드에서도 바뀌지 않음)
//     → 서명 캔버스 자체는 투명이라 저장되는 그림과 빈 칸 판단에는 영향 없음
// ────────────────────────────────────────────────────────────────
const SignaturePad = forwardRef(({ penColor = '#1C1C1E' }, ref) => {
    const canvasRef = useRef(null);
    const bgRef = useRef(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [mousePos, setMousePos] = useState(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);
        ctx.strokeStyle = penColor;
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        const bg = bgRef.current;
        if (bg) {
            bg.width = canvas.width;
            bg.height = canvas.height;
            const b = bg.getContext('2d');
            b.fillStyle = '#ffffff';
            b.fillRect(0, 0, bg.width, bg.height);
        }
    }, [penColor]);

    useImperativeHandle(ref, () => ({
        clear: () => {
            const canvas = canvasRef.current;
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        },
        getCanvas: () => canvasRef.current,
        isEmpty: () => {
            const canvas = canvasRef.current;
            const ctx = canvas.getContext('2d');
            const pixelBuffer = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
            return !pixelBuffer.some(color => color !== 0);
        }
    }));

    const getPos = (e) => {
        const canvas = canvasRef.current;
        const rect = canvas.getBoundingClientRect();
        const clientX = (e.touches ? e.touches[0].clientX : e.clientX);
        const clientY = (e.touches ? e.touches[0].clientY : e.clientY);
        return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const start = (e) => {
        setIsDrawing(true);
        const { x, y } = getPos(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.strokeStyle = penColor;
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const draw = (e) => {
        const pos = getPos(e);
        if (!e.touches) setMousePos(pos);
        if (!isDrawing) return;
        const ctx = canvasRef.current.getContext('2d');
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
    };

    return (
        <div
            className="w-full h-full relative cursor-none group"
            onMouseEnter={() => !isDrawing && setMousePos(null)}
            onMouseLeave={() => setMousePos(null)}
        >
            <canvas ref={bgRef} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" />
            <canvas
                ref={canvasRef}
                onMouseDown={start}
                onMouseMove={draw}
                onMouseUp={() => setIsDrawing(false)}
                onTouchStart={start}
                onTouchMove={draw}
                onTouchEnd={() => setIsDrawing(false)}
                className="relative w-full h-full touch-none"
            />
            {mousePos && (
                <div
                    className="absolute pointer-events-none rounded-full border border-white/50 shadow-xs"
                    style={{
                        left: mousePos.x,
                        top: mousePos.y,
                        width: '10px',
                        height: '10px',
                        backgroundColor: penColor,
                        transform: 'translate(-50%, -50%)'
                    }}
                />
            )}
        </div>
    );
});

export default SignaturePad;
