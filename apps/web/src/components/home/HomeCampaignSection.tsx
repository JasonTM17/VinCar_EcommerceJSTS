import Image from "next/image";
import Link from "next/link";
import { CAMPAIGN_ASSETS, type CampaignStoryImage } from "@/lib/car-assets";

export type CampaignStory = {
  eyebrow: string;
  title: string;
  description: string;
  image: CampaignStoryImage;
};

export type CampaignVideo = {
  src: string;
  poster: string;
  caption?: string;
};

export type CampaignContent = {
  eyebrow: string;
  title: string;
  description: string;
  video: CampaignVideo;
  stories: [CampaignStory, CampaignStory, CampaignStory];
  cta?: { label: string; href: string };
};

export type HomeCampaignSectionProps = {
  content?: CampaignContent;
  className?: string;
};

export const DEFAULT_CAMPAIGN_CONTENT: CampaignContent = {
  eyebrow: "Câu chuyện VinFast",
  title: "Hành trình điện hóa của Việt Nam",
  description: "Thiết kế chuẩn quốc tế, sản xuất tại nhà máy Hải Phòng, hướng tới cộng đồng xe điện toàn cầu.",
  video: {
    ...CAMPAIGN_ASSETS.video,
    caption: "Video giới thiệu dòng xe điện VinFast.",
  },
  stories: [
    {
      eyebrow: "Vận hành",
      title: "Cảm giác lái thuần điện",
      description: "Gia tốc mượt mà, vận hành êm ái trên mọi hành trình.",
      image: CAMPAIGN_ASSETS.stories.motion,
    },
    {
      eyebrow: "Hạ tầng",
      title: "Mạng lưới trạm sạc",
      description: "Hơn 150.000 cổng sạc trên toàn quốc, sạc nhanh tiện lợi.",
      image: CAMPAIGN_ASSETS.stories.charging,
    },
    {
      eyebrow: "Thiết kế",
      title: "Tỉ mỉ từng đường nét",
      description: "Ngôn ngữ thiết kế hiện đại, đậm bản sắc Việt Nam.",
      image: CAMPAIGN_ASSETS.stories.detail,
    },
  ],
  cta: { label: "Khám phá dòng xe", href: "/vehicles" },
};

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

function StoryCard({ story, className = "" }: { story: CampaignStory; className?: string }) {
  return (
    <article className={`overflow-hidden rounded-2xl border border-white/10 bg-white/5 ${className}`}>
      <Image
        src={story.image.src}
        alt={story.image.alt}
        width={story.image.width}
        height={story.image.height}
        sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
        className="aspect-[4/3] w-full object-cover"
      />
      <div className="p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#00B4D8]">
          {story.eyebrow}
        </p>
        <h3 className="mt-1 text-lg font-bold text-white">{story.title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">{story.description}</p>
      </div>
    </article>
  );
}

export function HomeCampaignSection({ content = DEFAULT_CAMPAIGN_CONTENT, className = "" }: HomeCampaignSectionProps) {
  const { eyebrow, title, description, video, stories, cta } = content;

  return (
    <section className={`bg-[#071326] text-white ${className}`}>
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <header className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#00B4D8]">{eyebrow}</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">{description}</p>
        </header>

        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          <figure className="overflow-hidden rounded-2xl border border-white/10 bg-black lg:col-span-7">
            <video
              controls
              preload="metadata"
              poster={video.poster}
              playsInline
              aria-label="Video giới thiệu xe điện VinFast"
              className="aspect-video w-full bg-black object-cover"
            >
              <source src={video.src} type="video/mp4" />
              Trình duyệt của bạn không hỗ trợ phát video.
            </video>
            {video.caption && (
              <figcaption className="border-t border-white/10 px-4 py-3 text-sm text-slate-300">
                {video.caption}
              </figcaption>
            )}
          </figure>

          <div className="grid gap-6 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
            {stories[0] && <StoryCard story={stories[0]} />}
            {stories[1] && <StoryCard story={stories[1]} />}
            {stories[2] && <StoryCard story={stories[2]} />}
          </div>
        </div>

        {cta && (
          <div className="mt-10 text-center">
            <Link
              href={cta.href}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#003F87] px-7 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#002D62] ${FOCUS_RING}`}
            >
              {cta.label}
              <span aria-hidden="true" className="material-symbols-outlined text-lg">
                arrow_forward
              </span>
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
