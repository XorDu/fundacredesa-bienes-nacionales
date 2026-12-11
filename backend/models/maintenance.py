"""Pydantic schemas for SUDEBIP maintenance records (Muebles, Inmuebles, Transporte)."""

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

MaintenanceScope = Literal["muebles", "inmuebles", "transporte"]
MaintenanceType = Literal["preventivo", "correctivo"]


class MaintenanceCreate(BaseModel):
    """Schema for recording an institutional maintenance activity."""

    scope: MaintenanceScope
    assetId: Optional[str] = Field(None, alias="assetId", max_length=80)
    assetCode: Optional[str] = Field("", alias="assetCode", max_length=60)
    specification: str = Field(..., min_length=2, max_length=200)
    locationOrType: Optional[str] = Field("", alias="locationOrType", max_length=120)
    maintenanceType: MaintenanceType = Field(..., alias="maintenanceType")
    activity: str = Field(..., min_length=3, max_length=500)
    materials: Optional[str] = Field("", max_length=400)
    costBs: float = Field(0.0, alias="costBs", ge=0.0)
    maintenanceDate: str = Field(
        ..., alias="maintenanceDate", pattern=r"^\d{4}-\d{2}-\d{2}$"
    )
    notes: Optional[str] = Field("", max_length=500)

    model_config = ConfigDict(populate_by_name=True)


class MaintenanceResponse(MaintenanceCreate):
    """Schema returned for maintenance records."""

    id: str
    createdBy: str = Field(..., alias="createdBy")
    createdAt: str = Field(..., alias="createdAt")

    model_config = ConfigDict(populate_by_name=True)
