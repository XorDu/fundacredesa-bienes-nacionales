"""Pydantic schemas for the 4-signature transfer workflow of national assets."""

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

SignatureSlot = Literal["presidencia", "emisor", "receptor", "bienes_nacionales"]


class SignatureInfo(BaseModel):
    """Details for a specific institutional signature slot."""

    signed: bool = False
    name: Optional[str] = None
    role: Optional[str] = None
    date: Optional[str] = None
    hash: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class TransferSignatures(BaseModel):
    """Container for the four mandatory institutional signature slots."""

    presidencia: SignatureInfo = Field(default_factory=SignatureInfo)
    emisor: SignatureInfo = Field(default_factory=SignatureInfo)
    receptor: SignatureInfo = Field(default_factory=SignatureInfo)
    bienes_nacionales: SignatureInfo = Field(default_factory=SignatureInfo)

    model_config = ConfigDict(populate_by_name=True)


class TransferCreate(BaseModel):
    """Schema for initiating an asset transfer request."""

    assetId: str = Field(..., alias="assetId", min_length=1, max_length=80)
    destDept: str = Field(..., alias="destDept", min_length=2, max_length=120)
    reason: str = Field(..., min_length=5, max_length=1000)
    notes: Optional[str] = Field(None, max_length=1000)
    transferCode: Optional[str] = Field(default="", alias="transferCode", max_length=20)

    model_config = ConfigDict(populate_by_name=True)


class SignatureRequest(BaseModel):
    """Schema for applying a digital signature to a transfer."""

    slot: SignatureSlot = Field(
        ...,
        description="Signature slot: presidencia, emisor, receptor, bienes_nacionales",
    )
    notes: Optional[str] = Field(None, max_length=500)


class CancelTransferRequest(BaseModel):
    """Schema for cancelling an existing transfer request."""

    reason: str = Field(
        ..., min_length=5, max_length=500, description="Justification for cancellation"
    )


class TransferResponse(BaseModel):
    """Comprehensive transfer record returned to the client."""

    id: str
    folio: str
    assetId: str = Field(..., alias="assetId")
    assetCode: str = Field(..., alias="assetCode")
    assetName: str = Field(..., alias="assetName")
    assetSerial: Optional[str] = Field(None, alias="assetSerial")
    originDept: str = Field(..., alias="originDept")
    destDept: str = Field(..., alias="destDept")
    reason: str
    notes: Optional[str] = None
    transferCode: Optional[str] = Field(default="", alias="transferCode")
    status: str
    cancelReason: Optional[str] = Field(None, alias="cancelReason")
    createdBy: Optional[str] = Field(None, alias="createdBy")
    createdAt: str = Field(..., alias="createdAt")
    signatures: TransferSignatures

    model_config = ConfigDict(populate_by_name=True)
