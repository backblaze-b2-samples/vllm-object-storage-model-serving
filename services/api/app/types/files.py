from datetime import datetime

from pydantic import Field

from app.types.base import ResponseModel


class FileMetadata(ResponseModel):
    """One stored object as the file list and the by-key metadata route see it."""

    key: str
    filename: str
    folder: str
    size_bytes: int
    size_human: str
    content_type: str
    uploaded_at: datetime
    url: str | None = Field(
        default=None,
        description=(
            "Public object URL, set only when B2_PUBLIC_URL_BASE is configured "
            "and the bucket is public. Null otherwise — the UI asks for a "
            "presigned URL instead."
        ),
    )


class FileMetadataDetail(ResponseModel):
    """Checksums recomputed on demand by re-reading a stored object (size-capped)."""

    filename: str
    size_bytes: int
    size_human: str
    mime_type: str
    extension: str
    md5: str
    sha256: str
    uploaded_at: datetime


class TextPreview(ResponseModel):
    """The first bytes of a text object (JSON, Markdown, plain text), size-capped."""

    key: str
    text: str = Field(description="UTF-8 decoded; undecodable bytes are replaced.")
    truncated: bool = Field(description="True when the object is larger than the cap.")
    size_bytes: int


class FileUrlResponse(ResponseModel):
    """A short-lived presigned GET for downloading or previewing one object."""

    url: str = Field(
        description=(
            "Presigned GET URL. Download URLs force an attachment "
            "disposition; preview URLs are signed inline so a PDF renders in "
            "place."
        )
    )


class DeleteFileResponse(ResponseModel):
    """Acknowledgement that one object was removed from the bucket."""

    deleted: bool
    key: str
