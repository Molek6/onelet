use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN};

/// The SHA-256 fingerprint of a flat's electricity meter number.
pub type FlatId = BytesN<32>;

/// A run of whole days, counted from 1 January 1970. `end` is the first day not included.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Period {
    pub start: u32,
    pub end: u32,
}

impl Period {
    pub fn overlaps(&self, other: &Period) -> bool {
        self.start < other.end && other.start < self.end
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Nobody has paid yet.
    Open,
    /// This tenant's rent is held by the contract until they get the keys.
    Held(Address),
    /// This tenant confirmed the keys and the landlord was paid.
    Let(Address),
    /// The rent went back to this tenant.
    Refunded(Address),
    /// The landlord took the listing down before anyone paid.
    Withdrawn,
}

/// One offer to rent one flat for one period. Several agents may offer the same flat.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    pub landlord: Address,
    pub flat: FlatId,
    pub period: Period,
    pub rent: i128,
    pub status: Status,
}

/// Days of a flat that are taken, and the listing that took them.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Booking {
    pub listing: u64,
    pub period: Period,
}

#[contracttype]
pub enum DataKey {
    Token,
    Listing(u64),
    /// The bookings of a flat that have not ended.
    Bookings(FlatId),
}

/// Keep in step with `CONTRACT_ERRORS` in src/client.js.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    ListingNotFound = 1,
    InvalidRent = 2,
    InvalidPeriod = 3,
    /// The meter number the tenant read is not the one on the listing.
    WrongFlat = 4,
    /// The listing is no longer open.
    NotOpen = 5,
    /// Somebody has already paid for this flat on some of these days.
    DatesTaken = 6,
    /// No rent is being held for this listing.
    NotHeld = 7,
    /// The tenant still has time to receive the keys.
    TooEarlyToRefund = 8,
    MoveInPassed = 9,
    TooManyBookings = 10,
    ListingNumberUsed = 11,
}

#[contractevent]
pub struct Listed {
    #[topic]
    pub flat: FlatId,
    pub listing: u64,
}

#[contractevent]
pub struct RentHeld {
    #[topic]
    pub flat: FlatId,
    pub listing: u64,
    pub tenant: Address,
}

#[contractevent]
pub struct KeysConfirmed {
    #[topic]
    pub flat: FlatId,
    pub listing: u64,
}

#[contractevent]
pub struct RentRefunded {
    #[topic]
    pub flat: FlatId,
    pub listing: u64,
}

#[contractevent]
pub struct ListingWithdrawn {
    #[topic]
    pub flat: FlatId,
    pub listing: u64,
}
