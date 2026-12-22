window.sample = {
  "date": "2026-12-22",
  "now": 11.5,
  "unit": "JST 当日0時からの経過時間（時間）",
  "workers": [
    "佐藤",
    "田中",
    "高橋",
    "伊藤",
    "森",
    "加藤",
    "吉田",
    "林"
  ],
  "machines": [
    "MC-01",
    "MC-02",
    "研磨-01",
    "研磨-02",
    "WIRE-01",
    "WIRE-02",
    "放電-01",
    "組立台",
    "プレス-03",
    "MC-03"
  ],
  "molds": [
    {
      "id": "K-2631",
      "name": "端子ケース",
      "customer": "北星電装",
      "due": 17
    },
    {
      "id": "K-2632",
      "name": "ポンプカバー",
      "customer": "若葉精機",
      "due": 40
    },
    {
      "id": "K-2633",
      "name": "シート金具",
      "customer": "東浜工業",
      "due": 41
    },
    {
      "id": "K-2634",
      "name": "ロック爪",
      "customer": "中央機器",
      "due": 64
    },
    {
      "id": "K-2635",
      "name": "制御盤ブラケット",
      "customer": "藤野電機",
      "due": 65
    },
    {
      "id": "K-2636",
      "name": "コネクタ枠",
      "customer": "北星電装",
      "due": 89
    },
    {
      "id": "K-2637",
      "name": "ガイド金具",
      "customer": "東浜工業",
      "due": 113
    },
    {
      "id": "K-2638",
      "name": "モーター台座",
      "customer": "若葉精機",
      "due": 137
    }
  ],
  "tasks": [
    {
      "id": 1,
      "mold": "K-2631",
      "part": "PB",
      "qty": 1,
      "size": "320×250×35",
      "machine": "MC-01",
      "process": "MC加工",
      "worker": "佐藤",
      "start": 8,
      "end": 10,
      "actual": {
        "start": 8,
        "end": 10.5,
        "qty": 1
      }
    },
    {
      "id": 2,
      "mold": "K-2631",
      "part": "PB",
      "qty": 1,
      "size": "320×250×35",
      "machine": "研磨-01",
      "process": "研磨",
      "worker": "高橋",
      "start": 10,
      "end": 12,
      "actual": {
        "start": 10.5,
        "qty": 0
      }
    },
    {
      "id": 3,
      "mold": "K-2631",
      "part": "PB",
      "qty": 1,
      "size": "320×250×35",
      "machine": "WIRE-01",
      "process": "ワイヤー",
      "worker": "森",
      "start": 13,
      "end": 16
    },
    {
      "id": 4,
      "mold": "K-2631",
      "part": "型組",
      "qty": 1,
      "size": "320×250×35",
      "machine": "組立台",
      "process": "型組",
      "worker": "林",
      "start": 16,
      "end": 18
    },
    {
      "id": 5,
      "mold": "K-2632",
      "part": "PP",
      "qty": 1,
      "size": "350×280×40",
      "machine": "MC-02",
      "process": "MC加工",
      "worker": "田中",
      "start": 8,
      "end": 12,
      "actual": {
        "start": 8,
        "qty": 0
      }
    },
    {
      "id": 6,
      "mold": "K-2632",
      "part": "PP",
      "qty": 1,
      "size": "350×280×40",
      "machine": "研磨-02",
      "process": "研磨",
      "worker": "伊藤",
      "start": 13,
      "end": 16
    },
    {
      "id": 7,
      "mold": "K-2632",
      "part": "PP",
      "qty": 1,
      "size": "350×280×40",
      "machine": "WIRE-02",
      "process": "ワイヤー",
      "worker": "加藤",
      "start": 32,
      "end": 36
    },
    {
      "id": 8,
      "mold": "K-2633",
      "part": "SB",
      "qty": 1,
      "size": "400×300×45",
      "machine": "WIRE-01",
      "process": "ワイヤー",
      "worker": "森",
      "start": 8,
      "end": 11
    },
    {
      "id": 9,
      "mold": "K-2633",
      "part": "SB",
      "qty": 1,
      "size": "400×300×45",
      "machine": "組立台",
      "process": "型組",
      "worker": "林",
      "start": 32,
      "end": 36
    },
    {
      "id": 10,
      "mold": "K-2633",
      "part": "トライ",
      "qty": 1,
      "size": "400×300×45",
      "machine": "プレス-03",
      "process": "トライ",
      "worker": "佐藤",
      "start": 37,
      "end": 40,
      "flag": "固定予定"
    },
    {
      "id": 11,
      "mold": "K-2634",
      "part": "SP",
      "qty": 1,
      "size": "250×200×30",
      "machine": "放電-01",
      "process": "放電",
      "worker": "吉田",
      "start": 8,
      "end": 16,
      "actual": {
        "start": 8.5,
        "qty": 0
      }
    },
    {
      "id": 12,
      "mold": "K-2634",
      "part": "SP",
      "qty": 1,
      "size": "250×200×30",
      "machine": "研磨-01",
      "process": "研磨",
      "worker": "高橋",
      "start": 32,
      "end": 36
    },
    {
      "id": 13,
      "mold": "K-2635",
      "part": "DB1",
      "qty": 1,
      "size": "300×220×25",
      "machine": "研磨-02",
      "process": "研磨",
      "worker": "伊藤",
      "start": 8,
      "end": 10,
      "actual": {
        "start": 8,
        "end": 9.5,
        "qty": 1
      }
    },
    {
      "id": 14,
      "mold": "K-2635",
      "part": "DB1",
      "qty": 1,
      "size": "300×220×25",
      "machine": "WIRE-02",
      "process": "ワイヤー",
      "worker": "加藤",
      "start": 10,
      "end": 15,
      "actual": {
        "start": 10,
        "qty": 0
      }
    },
    {
      "id": 15,
      "mold": "K-2636",
      "part": "DP",
      "qty": 1,
      "size": "420×310×50",
      "machine": "MC-01",
      "process": "MC加工",
      "worker": "佐藤",
      "start": 13,
      "end": 17
    },
    {
      "id": 16,
      "mold": "K-2636",
      "part": "DP",
      "qty": 1,
      "size": "420×310×50",
      "machine": "研磨-01",
      "process": "研磨",
      "worker": "高橋",
      "start": 37,
      "end": 40
    },
    {
      "id": 17,
      "mold": "K-2637",
      "part": "入子",
      "qty": 4,
      "size": "60×40×20",
      "machine": "MC-02",
      "process": "MC加工",
      "worker": "田中",
      "start": 13,
      "end": 16,
      "flag": "保留"
    },
    {
      "id": 18,
      "mold": "K-2637",
      "part": "入子",
      "qty": 4,
      "size": "60×40×20",
      "machine": "放電-01",
      "process": "放電",
      "worker": "吉田",
      "start": 32,
      "end": 40
    },
    {
      "id": 19,
      "mold": "K-2638",
      "part": "コア",
      "qty": 4,
      "size": "45×30×25",
      "machine": "MC-03",
      "process": "MC加工",
      "worker": "田中",
      "start": 32,
      "end": 36
    },
    {
      "id": 20,
      "mold": "K-2638",
      "part": "コア",
      "qty": 4,
      "size": "45×30×25",
      "machine": "WIRE-01",
      "process": "ワイヤー",
      "worker": "森",
      "start": 37,
      "end": 41
    }
  ]
};
