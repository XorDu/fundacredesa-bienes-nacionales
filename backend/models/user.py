"""Pydantic schemas for authentication and user management.

Defines schemas for login credentials, password changes, token payloads, and user CRUD.
"""

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

UserRole = Literal["presidencia", "bienes_nacionales", "admin", "user"]


class LoginRequest(BaseModel):
    """Schema for authentication credentials."""

    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    """Schema for self-service password rotation."""

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class UserBase(BaseModel):
    """Base user fields."""

    username: str = Field(
        ...,
        min_length=3,
        max_length=50,
        pattern=r"^[a-zA-Z0-9._-]+$",
        description="Institutional username",
    )
    name: str = Field(..., min_length=2, max_length=120)
    department: str = Field(..., min_length=2, max_length=120)
    role: UserRole

    model_config = ConfigDict(populate_by_name=True)


class UserCreate(UserBase):
    """Schema for user account registration."""

    password: str = Field(..., min_length=8, max_length=128)


class UserUpdate(BaseModel):
    """Schema for updating an existing user account."""

    name: Optional[str] = Field(None, min_length=2, max_length=120)
    department: Optional[str] = Field(None, min_length=2, max_length=120)
    role: Optional[UserRole] = None
    password: Optional[str] = Field(None, min_length=8, max_length=128)
    isActive: Optional[bool] = Field(None, alias="isActive")

    model_config = ConfigDict(populate_by_name=True)


class UserResponse(UserBase):
    """Safe user serialization schema excluding sensitive hash fields."""

    id: str
    isActive: bool = Field(True, alias="isActive")
    createdAt: Optional[str] = Field(None, alias="createdAt")

    model_config = ConfigDict(populate_by_name=True)


class TokenResponse(BaseModel):
    """Response returned upon successful JWT authentication."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse
