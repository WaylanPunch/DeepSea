import React from 'react';

const Logo = ({ size = 32 }) => {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width={size} height={size}>
            <style>
            </style>
            <rect x="10" y="10" width="80" height="80" stroke="#111111" stroke-width="8" fill="none"></rect>

            <line x1="25" y1="35" x2="75" y2="35" stroke="#111111" stroke-width="8"></line>
            <line x1="25" y1="50" x2="75" y2="50" stroke="#111111" stroke-width="8"></line>

            <line x1="25" y1="65" x2="50" y2="65" stroke="#E84A27" stroke-width="8">
                <animate
                    attributeName="opacity"
                    values="1;0.2;1"
                    dur="1.5s"
                    repeatCount="indefinite"
                />
            </line>
        </svg>
    );
};

export default Logo;