import { BrandLogo } from "./BrandLogo";
import type { ContentVersion } from "@trigenys/studio-contracts";
import { countWords, formatWords } from "./words";

// LinkedIn folds a post after roughly this many characters; the exact cut
// depends on the device, which is why the figure is shown as approximate.
const LINKEDIN_FOLD = 210;

/** Text-only previews of the latest version: no media, no claim about the final rendering. */
export function ContentPreviews({ title, product, version }: { title: string; product: string; version: ContentVersion }) {
  const body = version.body.trim();
  const folded = body.length > LINKEDIN_FOLD;
  return (
    <>
      <div className="preview-grid">
        <article className="preview-card" aria-labelledby="preview-linkedin">
          <h3 id="preview-linkedin"><BrandLogo brand="linkedin" size={18} />LinkedIn</h3>
          <p className="preview-author">{product}</p>
          <p className="preview-body">{folded ? `${body.slice(0, LINKEDIN_FOLD).trimEnd()}…` : body}</p>
          <p className="muted">
            {folded ? `Texte replié après environ ${LINKEDIN_FOLD} caractères, sur ${body.length.toLocaleString("fr-FR")}.` : "Texte affiché en entier, sans repli."}
          </p>
        </article>
        <article className="preview-card" aria-labelledby="preview-blog">
          <h3 id="preview-blog"><BrandLogo brand="blog" size={18} />Blog</h3>
          <p className="preview-title">{title}</p>
          <p className="preview-body preview-body-long">{body}</p>
          <p className="muted">{formatWords(countWords(body))}</p>
        </article>
      </div>
      <p className="muted">
        Version {version.n}. Aperçu textuel uniquement : le rendu réel dépend du réseau et des médias.
      </p>
    </>
  );
}
