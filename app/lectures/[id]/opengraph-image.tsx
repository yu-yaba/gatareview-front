import { ImageResponse } from 'next/og';
import { readFileSync } from 'fs';
import path from 'path';
import { getLectureForMetadata } from '@/app/_helpers/serverLectureApi';

// 同じ文字の組み合わせなら結果は変わらない。保存しておくと、Google Fonts につながらないときも画像を作れる
const FONT_CACHE: RequestInit = { next: { revalidate: 30 * 24 * 60 * 60 } };

async function loadFont(subset: string, weight: number) {
  const fontResponse = await fetch(
    `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@${weight}&text=${encodeURIComponent(subset)}`,
    FONT_CACHE
  );
  if (!fontResponse.ok) {
    throw new Error(`Failed to fetch font CSS for weight ${weight}`);
  }

  const fontCss = await fontResponse.text();
  const fontUrl = fontCss.match(/url\((.*?)\)/)?.[1];
  if (!fontUrl) {
    throw new Error(`Failed to extract font URL for weight ${weight}`);
  }

  const fontDataResponse = await fetch(fontUrl, FONT_CACHE);
  if (!fontDataResponse.ok) {
    throw new Error(`Failed to fetch font data for weight ${weight}`);
  }

  return fontDataResponse.arrayBuffer();
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lecture = await getLectureForMetadata(id);

  if (!lecture) {
    return new Response('Not Found', { status: 404 });
  }

  const textSubset = `${lecture.title}${lecture.lecturer}${lecture.faculty}平均評価ガタレビュ！${lecture.avg_rating?.toFixed(1) || 'N/A'}`;
  const boldFont = await loadFont(textSubset, 700);
  const logoPath = path.join(process.cwd(), 'public', 'green-footer-title.png');
  const logoData = readFileSync(logoPath);

  return new ImageResponse(
    (
      <div // ルート: 緑色の背景 (枠として機能)
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#22c55e', // 緑色
        }}
      >
        <div // 内側の白いコンテンツエリア
          style={{
            width: '1120px',
            height: '550px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backgroundColor: '#fff',
            borderRadius: '30px',
            padding: '60px',
            color: '#000',
            fontFamily: '"Noto Sans JP"',
            fontWeight: 700, // 全体を太字に
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)', // 軽い影を追加
          }}
        >
          {/* 上部: 講義情報 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '72px', lineHeight: 1.1 }}>{lecture.title}</div>
            <div style={{ display: 'flex', flexDirection: 'row', marginTop: '60px'}}>
              <div style={{ fontSize: '40px', color: '#166534' }}>{lecture.faculty}</div>
              <div style={{ fontSize: '40px', marginLeft: '80px', color: '#166534' }}>{lecture.lecturer}</div>
            </div>
          </div>

          {/* 下部: 評価とロゴ */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#f59e0b',marginBottom: '25px' }}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 .587l3.668 7.568 8.332 1.151-6.064 5.828 1.48 8.279-7.416-3.967-7.417 3.967 1.481-8.279-6.064-5.828 8.332-1.151z" />
              </svg>
              <div style={{ fontSize: '60px' }}>
                {lecture.avg_rating?.toFixed(1) || 'N/A'}
              </div>
            </div>
            <img src={logoData.buffer as any} width={350} alt="ガタレビュ！" />
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      // 既定ではアクセスのたびに画像を作り直す。CDN に1時間保存し、その後1日は古い画像を返しながら更新する。
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400' },
      fonts: [
        {
          name: 'Noto Sans JP',
          data: boldFont,
          weight: 700,
          style: 'normal',
        },
      ],
    }
  );
}
