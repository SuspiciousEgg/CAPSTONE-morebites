import { useEffect, useState } from 'react'
import { LuCamera, LuExternalLink, LuImageOff, LuX } from 'react-icons/lu'
import { resolveMediaUrl } from '../api/client'
import './ProofPhotoModal.css'

export default function ProofPhotoModal({ proof, onClose }) {
  const [imgError, setImgError] = useState(false)
  const imageUrl = resolveMediaUrl(proof?.url)

  useEffect(() => {
    setImgError(false)
  }, [imageUrl])

  useEffect(() => {
    if (!proof) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [proof, onClose])

  if (!proof || !imageUrl) return null

  return (
    <div
      className="proof-lightbox-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="proof-lightbox-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Proof of Delivery Photo"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="proof-lightbox-head">
          <div className="proof-lightbox-title-wrap">
            <span className="proof-lightbox-icon">
              <LuCamera size={16} />
            </span>
            <div>
              <h3 className="proof-lightbox-title">
                Proof of Delivery {proof.orderId ? `· ${proof.orderId}` : ''}
              </h3>
              <p className="proof-lightbox-sub">
                {[
                  proof.rider ? `Rider: ${proof.rider}` : null,
                  proof.customer ? `Customer: ${proof.customer}` : null,
                  proof.deliveredAt || null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Uploaded upon delivery confirmation'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="proof-lightbox-close"
            onClick={onClose}
            aria-label="Close photo preview"
          >
            <LuX size={18} />
          </button>
        </div>

        <div className="proof-lightbox-stage">
          {imgError ? (
            <div className="proof-lightbox-error">
              <LuImageOff size={32} />
              <p>Could not load the delivery photo.</p>
              <a
                href={imageUrl}
                target="_blank"
                rel="noreferrer"
                className="proof-lightbox-open-link"
              >
                Try opening directly <LuExternalLink size={13} />
              </a>
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={`Proof of delivery for ${proof.orderId || 'order'}`}
              className="proof-lightbox-img"
              onError={() => setImgError(true)}
            />
          )}
        </div>

        {proof.remarks ? (
          <div className="proof-lightbox-remarks">
            <strong>Delivery Remarks:</strong> {proof.remarks}
          </div>
        ) : null}

        <div className="proof-lightbox-foot">
          <a
            href={imageUrl}
            target="_blank"
            rel="noreferrer"
            className="proof-lightbox-open-btn"
          >
            <LuExternalLink size={14} />
            <span>Open Full Image</span>
          </a>
          <button
            type="button"
            className="proof-lightbox-close-btn"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
