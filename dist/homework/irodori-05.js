const item = (id, prompt, answers, review = false, type = 'sentence') => ({ id, prompt, answers, review, type });
const breakfast = '朝ご飯、いつも、何を食べますか？';
const same = value => Array(7).fill(value);

const likes = [
  ['魚、好きですか？', '魚', 'は', false, true],
  ['何が好きですか？', '肉', 'が', true, true],
  ['日本の食べ物、何が好きですか？', '天ぷら', 'が', true, true],
  ['すしは？', 'すし', 'は', false],
  ['うどん、好きですか？', 'はい、', '', true],
  ['ラーメンは？', 'ラーメン', 'も', true],
  ['コーヒー、好きですか？', '私は、コーヒー', 'は', false, true],
  ['何が好きですか？', 'お酒', 'が', true],
  ['納豆、好きですか？', '納豆', 'は', false],
  ['梅干しは？', '梅干し', 'も', false]
];

const breakfastChoices = ['パン', 'ご飯', 'シリアル', 'サラダ', '牛乳', 'みそ汁', 'スープ', '水'];

export const sections = [
  {
    title: 'Thích và không thích',
    pattern: 'N が好きです・N は好きじゃないです',
    instruction: 'Đọc hội thoại và điền trợ từ hoặc cụm diễn tả sở thích theo gợi ý.',
    example: '魚は、好きじゃないです。',
    rows: likes.map(([question, word, particle, positive, comma], index) => {
      const id = `likes-${index + 1}`;
      return {
        number: index % 2 === 0 ? index / 2 + 1 : null,
        prompt: `A：${question}`,
        line: [`B：${word}`, ...(particle ? [item(id + '-particle', 'Trợ từ', [particle], false, 'particle'), comma ? '、' : ''] : []),
          item(id + '-phrase', positive ? 'Thích' : 'Không thích',
            positive ? ['好きです', 'すきです'] : ['好きじゃないです', 'すきじゃないです'], false, 'phrase'), '。']
      };
    })
  },
  {
    title: 'Từ chối nhẹ nhàng',
    pattern: 'N はちょっと…',
    instruction: 'Dùng từ gợi ý để trả lời bằng mẫu từ chối lịch sự.',
    example: '納豆 → 納豆はちょっと…',
    rows: [
      ['梅干し、大丈夫ですか？', '梅干し', ['梅干し', 'うめぼし']],
      ['すし、好きですか？\nB：はい、好きです。\nA：わさびは、だいじょうぶですか？', 'わさび', ['わさび']],
      ['お酒、飲みますか？', 'お酒', ['お酒', 'おさけ']],
      ['日本の食べ物、何が好きですか？\nB：天ぷらと、牛丼と、ラーメンが好きです。\nA：すしは？', 'すし', ['すし', '寿司']],
      ['コーヒー、飲む？', 'コーヒー', ['コーヒー']]
    ].map(([question, hint, words], i) => ({
      number: i + 1,
      prompt: 'A：' + question,
      hint,
      after: i === 4 ? 'A：じゃあ、お茶、飲む？\nB：はい、いただきます。' : '',
      line: [i === 0 || i === 2 ? 'B：すみません、' : 'B：あ、', item(`refuse-${i + 1}`, 'Câu trả lời', words.map(word => word + 'はちょっと'))]
    }))
  },
  {
    title: 'Hỏi ăn hay uống',
    pattern: 'V-ますか？・辞書形',
    instruction: 'Đặt câu hỏi với món cho sẵn. Có thể dùng dạng lịch sự hoặc thân mật.',
    example: 'お茶、飲みますか？ ／ お茶、飲む？',
    rows: [
      ['ビール', '飲みますか', '飲む', 'のみますか', 'のむ'],
      ['ラーメン', '食べますか', '食べる', 'たべますか', 'たべる'],
      ['ジュース', '飲みますか', '飲む', 'のみますか', 'のむ'],
      ['ヨーグルト', '食べますか', '食べる', 'たべますか', 'たべる'],
      ['コーヒー', '飲みますか', '飲む', 'のみますか', 'のむ']
    ].map(([word, ...verbs], i) => ({
      number: i + 1, prompt: word, field: item(`ask-${i + 1}`, 'Câu hỏi', verbs.flatMap(verb => [word + verb, word + 'を' + verb]))
    }))
  },
  {
    title: 'Nói về bữa sáng',
    pattern: 'N を V-ます',
    instruction: 'Dùng món cho sẵn để trả lời. Phân biệt món ăn với đồ uống.',
    example: 'パンとたまごを食べます。牛乳を飲みます。',
    rows: [
      ['ご飯、梅干し', ['ご飯と梅干しを食べます', 'ごはんとうめぼしをたべます']],
      ['パン、コーヒー', ['パンを食べます。コーヒーを飲みます', 'パンをたべます。コーヒーをのみます']],
      ['ヨーグルト、トマトジュース', ['ヨーグルトを食べます。トマトジュースを飲みます', 'ヨーグルトをたべます。トマトジュースをのみます']],
      ['サラダ、スープ', ['サラダを食べます。スープを飲みます', 'サラダをたべます。スープをのみます']],
      ['シリアル、果物', ['シリアルと果物を食べます', 'シリアルとくだものをたべます']]
    ].map(([hint, answers], i) => ({number: i + 1, prompt: breakfast, hint, field: item(`meal-${i + 1}`, 'Câu trả lời', answers, true)}))
  },
  {
    title: 'Chọn đúng món',
    pattern: 'V-ません・V-ないです',
    instruction: 'Chọn tất cả món được ăn hoặc uống trong mỗi câu.',
    example: 'パンを食べます。牛乳を飲みます。 → パン・牛乳',
    choices: breakfastChoices,
    rows: [
      ['ご飯を食べます。パンは食べません。みそ汁を飲みます。', ['ご飯', 'みそ汁']],
      ['パンは食べないです。シリアルとサラダを食べます。', ['シリアル', 'サラダ']],
      ['朝ご飯は食べません。水を飲みます。', ['水']],
      ['スープを飲みます。みそ汁は飲まないです。', ['スープ']],
      ['パンとサラダを食べます。シリアルは食べません。', ['パン', 'サラダ']]
    ].map(([prompt, answers], i) => ({number: i + 1, prompt, field: item(`choose-${i + 1}`, 'Món được ăn hoặc uống', answers, false, 'multi-select')}))
  },
  {
    title: 'Đọc bảng bữa sáng',
    pattern: 'いつも・よく・あまり',
    instruction: 'Dựa vào lịch bữa sáng để trả lời. Có thể có nhiều cách diễn đạt đúng.',
    example: 'いつもパンを食べます。よくたまごを食べます。',
    rows: [
      [[...Array(6).fill('シリアル'), 'ご飯'], ['いつもシリアルを食べます。ご飯はあまり食べません', 'よくシリアルを食べます。ご飯はあまり食べません']],
      [same('ご飯・みそ汁'), ['いつもご飯を食べます。みそ汁を飲みます', 'ご飯とみそ汁です']],
      [['パン・ヨーグルト', 'パン・果物', 'ヨーグルト・果物', 'パン・果物', 'パン・ヨーグルト', 'パン・果物', 'ヨーグルト・果物'], ['パンと果物とヨーグルトをよく食べます']],
      [['牛乳', '牛乳', 'パン・牛乳', '牛乳', '牛乳', '牛乳', 'パン・牛乳'], ['朝ご飯はあまり食べません。牛乳を飲みます', 'パンはあまり食べません。いつも牛乳を飲みます']],
      [same('水'), ['朝ご飯は食べません。水を飲みます', '朝ご飯は食べないです。水を飲みます']]
    ].map(([table, answers], i) => ({number: i + 1, prompt: breakfast, table, field: item(`frequency-${i + 1}`, 'Câu trả lời', answers, true, 'table-response')}))
  }
];
