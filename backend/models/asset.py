"""Pydantic schemas for national asset management.

Models for asset creation, modification, filtering, and API serialization
with strict catalog and value validation.
"""

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

AssetCategory = Literal[
    "computadora",
    "impresora",
    "mobiliario",
    "servidor",
    "vehiculo",
    "telecomunicaciones",
    "audiovisual",
    "laboratorio",
    "electricidad",
    "otro",
]

AssetStatus = Literal[
    "operativo",
    "mantenimiento",
    "dañado",
    "desincorporado",
]


class AssetBase(BaseModel):
    """Base asset fields common to creation and retrieval."""

    code: str = Field(..., min_length=3, max_length=60, description="Unique asset code")
    category: AssetCategory = Field(..., description="Official asset category")
    name: str = Field(..., min_length=2, max_length=200, description="Descriptive name")
    brand: str = Field(..., min_length=1, max_length=100, description="Manufacturer or brand")
    model: str = Field(..., min_length=1, max_length=100, description="Hardware model")
    serial: str = Field(..., min_length=1, max_length=100, description="Serial number")
    department: str = Field(..., min_length=2, max_length=120, description="Department assigned")
    status: AssetStatus = Field(..., description="Operational status")
    responsible: str = Field(..., min_length=2, max_length=120, description="Custodial staff member")
    value: float = Field(0.0, ge=0.0, description="Estimated or book value (>= 0)")
    acquisitionDate: str = Field(
        ...,
        alias="acquisitionDate",
        pattern=r"^\d{4}-\d{2}-\d{2}$",
        description="Acquisition date (YYYY-MM-DD)",
    )
    notes: Optional[str] = Field(None, max_length=1000, description="Technical observations")
    zone: Optional[str] = Field(None, max_length=50, description="Department zone ID for 3D view")

    model_config = ConfigDict(populate_by_name=True)


class AssetCreate(AssetBase):
    """Schema for adding a new asset to the registry (server assigns ID)."""


class AssetUpdate(BaseModel):
    """Schema for updating an existing asset."""

    code: Optional[str] = Field(None, min_length=3, max_length=60)
    category: Optional[AssetCategory] = None
    name: Optional[str] = Field(None, min_length=2, max_length=200)
    brand: Optional[str] = Field(None, min_length=1, max_length=100)
    model: Optional[str] = Field(None, min_length=1, max_length=100)
    serial: Optional[str] = Field(None, min_length=1, max_length=100)
    department: Optional[str] = Field(None, min_length=2, max_length=120)
    status: Optional[AssetStatus] = None
    responsible: Optional[str] = Field(None, min_length=2, max_length=120)
    value: Optional[float] = Field(None, ge=0.0)
    acquisitionDate: Optional[str] = Field(
        None, alias="acquisitionDate", pattern=r"^\d{4}-\d{2}-\d{2}$"
    )
    notes: Optional[str] = Field(None, max_length=1000)
    zone: Optional[str] = Field(None, max_length=50)

    model_config = ConfigDict(populate_by_name=True)


class AssetResponse(AssetBase):
    """Schema returned by asset endpoints."""

    id: str
    createdAt: str = Field(..., alias="createdAt")

    model_config = ConfigDict(populate_by_name=True)
