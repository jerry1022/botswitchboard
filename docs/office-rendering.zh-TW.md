# 3D 辦公室渲染評估

現階段建議保留 Canvas 預設，等需要角色走動、真實遮擋、燈光或 glTF 模型時再做選用的 Three.js 模式。現已在團隊中心 /studio 實作可選的本機 Three.js 辦公室，沿用既有 Dashboard 作為備援。尚未量測兩個引擎的 FPS。

## 現況

- `src/office3d.ts` 整理資料，`public/office3d-math.js` 計算布局、相機、投影和點擊範圍，`public/office3d.js` 在 2D Canvas 繪製。這次巡覽每六秒選取下一張桌子，沿用現有鏡頭與資料。
- 目前可在無 WebGL 的環境運作，靜態 demo、Dashboard 與桌面程式都需要維持離線可用。資料來源、選取狀態和控制面板可以共用。

## 試作順序

1. 保持 `GET /api/office3d` 與 `sync(payload)`。抽出選取、巡覽和相機目標，在獨立 canvas 上延遲載入本機打包的 Three.js。檢查 npm、Docker、Electron 及靜態網站產物都含模組，維持現有 CSP。
2. 使用 PerspectiveCamera、Raycaster 和簡化碰撞盒。桌椅共用幾何體及材質，以 InstancedMesh 減少重複繪製。標籤使用 DOM 文字，保留鍵盤名冊。先做低多邊形角色和烘焙陰影，測試後再開即時陰影。
3. 在 WebGL2 不可用、context 丟失時切回 Canvas。頁面不可見時停繪，離開頁面釋放材質、紋理與幾何體。低動態偏好使用瞬間換景。
4. 用相同 Bot 資料在 8、32、100 個座位下錄製 60 秒巡覽、點選和縮放。比較冷啟動、腳本大小、記憶體與第 95 百分位幀時間。建議驗收目標為一般筆電 32 席低於 33 ms、切換 20 次後記憶體無持續增長，並驗證停用 GPU 時仍能操作。

首個值得試作的效果是交接路徑。要先將 Task Wall 的改派事件提供給辦公室，讓光點從原負責人移動到新座位。畫面應標示這是任務改派，等 Agent 回報進度才顯示工作中。
