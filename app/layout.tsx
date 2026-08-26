import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '合成识数鸡',
  description: '让相同的识数鸡碰撞合成，挑战更高等级。',
  icons: { icon: '/stickers/09-king.png' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head>
        <link rel="preload" as="image" href="./initial-chicken.webp" fetchPriority="high" />
      </head>
      <body>{children}</body>
    </html>
  );
}
