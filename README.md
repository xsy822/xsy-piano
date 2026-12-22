# 小世炎钢琴 3

在浏览器里把 MIDI 变成可以跟着弹的乐谱。五线谱、下落的音符和 88 键键盘共用一条时间线，拖动进度条就能反复听一句。

![播放《潮生 · 钢琴》时的双手指示、键盘和同步五线谱](docs/preview.png)

## 开始演奏

用 Node.js 24 和 npm 在仓库根目录运行以下命令。首次安装依赖需要联网。

```sh
npm ci
npm run build
npm start
```

打开 [127.0.0.1:5197](http://127.0.0.1:5197)，点击播放或按空格。首次发声需要一次点击或按键。按 Ctrl+C 关闭本地服务。

- **第一次试弹**　选《潮生 · 练习》，把“聆听”切换为“练习”。这句只有五个音，弹对当前音才会继续。
- **练节奏**　选《潮生 · 钢琴》，放慢速度，切换到“跟弹”让伴奏持续前进。切回“聆听”可以对照完整演奏。
- **试自己的乐谱**　在曲库底部选择“导入乐谱”，支持 MIDI、PNO 和兼容的 JSON。也可以选择“自由演奏”，使用电脑键盘、触摸屏或浏览器支持的 MIDI 设备。

本地导入的乐谱、收藏和偏好保存在当前浏览器中。换浏览器、换端口会进入不同的数据空间，清理站点数据前请先备份。

## 曲库和声音

仓库附带原创曲目《潮生》的练习、钢琴和合奏三个版本。构建过程会把 [示例 MIDI](examples/) 转成播放文件和曲目索引。声音由 Web Audio 实时合成，不需要下载录音音源或连接曲库服务。

要改编示例，可以编辑 [score.py](examples/score.py)。在装有 `mido==1.3.3` 的 Python 环境里，从仓库根目录运行 `python examples/score.py` 会重写这三个 MIDI。正常使用只需要 Node.js。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 生成示例曲库并启动 Vite，地址见终端 |
| `npm test` | 运行乐谱解析、播放调度、音色、练习判定和本机数据等测试 |
| `npm run check` | 运行测试、生成示例、执行 Vue 类型检查并构建 `dist/` |
| `npm start` | 仅在本机预览已构建的 `dist/` |

乐谱解析从 [music/codec.ts](app/src/music/codec.ts) 开始，合成器在 [audio](app/src/audio/)，舞台绘制在 [visual](app/src/visual/)。[scripts/examples.ts](scripts/examples.ts) 定义示例曲目和音色索引。

## 许可

项目原创部分采用 [MIT-FC 1.0](LICENSE)。依赖、字体及着色器改编部分遵循各自许可，详见[第三方许可](docs/第三方许可.txt)、[Bravura](app/public/Bravura-LICENSE.txt) 和 [WebGL Fluid Simulation](app/public/Fluid-LICENSE.txt)。
